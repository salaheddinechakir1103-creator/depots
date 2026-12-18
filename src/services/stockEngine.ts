import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activityLogs,
  notifications,
  payments,
  products,
  purchaseItems,
  purchases,
  saleItems,
  sales,
  stockMovements,
  warehouseStock,
} from '../db/schema.ts';

type DbTx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export function round2(n: number): number {
  return Math.round((Number(n) || 0) * 100) / 100;
}

export function fmt2(n: number): string {
  return round2(n).toFixed(2);
}

export async function logActivity(
  tx: DbTx | typeof db,
  params: {
    userId?: number | null;
    userName?: string | null;
    action: string;
    module: string;
    entityType?: string;
    entityId?: number;
    details?: Record<string, unknown>;
    ipAddress?: string;
  },
): Promise<void> {
  await tx.insert(activityLogs).values({
    userId: params.userId ?? null,
    userName: params.userName ?? 'Système',
    action: params.action,
    module: params.module,
    entityType: params.entityType ?? null,
    entityId: params.entityId ?? null,
    details: params.details ?? null,
    ipAddress: params.ipAddress ?? null,
  });
}

export async function syncProductTotalQuantity(tx: DbTx, productId: number): Promise<number> {
  const sumRes = await tx
    .select({
      total: sql<string>`COALESCE(SUM(${warehouseStock.quantity}), 0)::text`,
    })
    .from(warehouseStock)
    .where(eq(warehouseStock.productId, productId));

  const totalQty = round2(Number(sumRes[0]?.total ?? 0));

  await tx
    .update(products)
    .set({
      currentQuantity: fmt2(totalQty),
      updatedAt: new Date(),
    })
    .where(eq(products.id, productId));

  return totalQty;
}

export async function checkAndCreateStockNotification(tx: DbTx, productId: number): Promise<void> {
  const prodRows = await tx.select().from(products).where(eq(products.id, productId)).limit(1);
  if (prodRows.length === 0) return;
  const prod = prodRows[0];
  const qty = Number(prod.currentQuantity);
  const threshold = Number(prod.minStockThreshold);

  if (qty <= 0) {
    await tx.insert(notifications).values({
      type: 'RUPTURE_STOCK',
      severity: 'danger',
      title: `Rupture de stock : ${prod.name}`,
      message: `Le produit ${prod.sku} (${prod.name}) est en rupture de stock (0 ${prod.unit}).`,
      entityType: 'product',
      entityId: prod.id,
    });
  } else if (qty <= threshold) {
    await tx.insert(notifications).values({
      type: 'STOCK_FAIBLE',
      severity: 'warning',
      title: `Stock faible : ${prod.name}`,
      message: `Stock actuel (${qty} ${prod.unit}) inférieur ou égal au seuil minimum (${threshold}).`,
      entityType: 'product',
      entityId: prod.id,
    });
  }
}

export async function applyWarehouseDelta(
  tx: DbTx,
  params: {
    productId: number;
    warehouseId: number;
    targetWarehouseId?: number | null;
    delta: number; // positive adds stock, negative removes stock
    movementType: string;
    referenceType: string;
    referenceId?: number | null;
    referenceNumber?: string | null;
    userId?: number | null;
    userName?: string | null;
    notes?: string | null;
    allowNegative?: boolean;
  },
): Promise<{ previousQty: number; newQty: number }> {
  const delta = round2(params.delta);
  const existing = await tx
    .select()
    .from(warehouseStock)
    .where(
      and(
        eq(warehouseStock.warehouseId, params.warehouseId),
        eq(warehouseStock.productId, params.productId),
      ),
    )
    .limit(1);

  const previousQty = existing.length > 0 ? round2(Number(existing[0].quantity)) : 0;
  const newQty = round2(previousQty + delta);

  if (newQty < 0 && !params.allowNegative) {
    const prodRows = await tx
      .select({ name: products.name, sku: products.sku })
      .from(products)
      .where(eq(products.id, params.productId))
      .limit(1);
    const label = prodRows[0] ? `${prodRows[0].name} (${prodRows[0].sku})` : `#${params.productId}`;
    throw new Error(
      `Stock insuffisant dans l'entrepôt pour ${label} : disponible ${previousQty}, demandé ${Math.abs(delta)}.`,
    );
  }

  if (existing.length > 0) {
    await tx
      .update(warehouseStock)
      .set({ quantity: fmt2(newQty), updatedAt: new Date() })
      .where(eq(warehouseStock.id, existing[0].id));
  } else {
    await tx.insert(warehouseStock).values({
      warehouseId: params.warehouseId,
      productId: params.productId,
      quantity: fmt2(newQty),
    });
  }

  if (delta !== 0) {
    await tx.insert(stockMovements).values({
      productId: params.productId,
      warehouseId: params.warehouseId,
      targetWarehouseId: params.targetWarehouseId ?? null,
      quantity: fmt2(delta),
      previousQuantity: fmt2(previousQty),
      newQuantity: fmt2(newQty),
      movementType: params.movementType,
      referenceType: params.referenceType,
      referenceId: params.referenceId ?? null,
      referenceNumber: params.referenceNumber ?? null,
      userId: params.userId ?? null,
      userName: params.userName ?? 'Système',
      notes: params.notes ?? null,
    });
  }

  await syncProductTotalQuantity(tx, params.productId);
  await checkAndCreateStockNotification(tx, params.productId);

  return { previousQty, newQty };
}

// Reconcile purchase stock: idempotent delta engine (Rules 1, 3, 4, 8)
export async function reconcilePurchaseStock(
  tx: DbTx,
  purchaseId: number,
  user: { id: number | null; fullName: string },
): Promise<void> {
  const purchaseRows = await tx.select().from(purchases).where(eq(purchases.id, purchaseId)).limit(1);
  if (purchaseRows.length === 0) throw new Error('Achat introuvable.');
  const purchase = purchaseRows[0];

  const items = await tx
    .select()
    .from(purchaseItems)
    .where(eq(purchaseItems.purchaseId, purchaseId));

  const stockAffectingStatuses = new Set(['Confirmé', 'Reçu', 'Partiellement reçu']);
  const isActive = stockAffectingStatuses.has(purchase.status);

  // Sum already applied movements per product for this purchase across any warehouse
  const priorMovements = await tx
    .select({
      productId: stockMovements.productId,
      warehouseId: stockMovements.warehouseId,
      appliedQty: sql<string>`COALESCE(SUM(${stockMovements.quantity}), 0)::text`,
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.referenceType, 'purchase'),
        eq(stockMovements.referenceId, purchaseId),
      ),
    )
    .groupBy(stockMovements.productId, stockMovements.warehouseId);

  // Target quantity per (warehouseId, productId)
  const targetMap = new Map<string, { warehouseId: number; productId: number; qty: number }>();
  if (isActive) {
    for (const item of items) {
      const targetQty =
        purchase.status === 'Partiellement reçu'
          ? Math.min(round2(Number(item.receivedQuantity)), round2(Number(item.quantity)))
          : round2(Number(item.quantity));
      const key = `${purchase.warehouseId}:${item.productId}`;
      const existing = targetMap.get(key);
      targetMap.set(key, {
        warehouseId: purchase.warehouseId,
        productId: item.productId,
        qty: round2((existing?.qty ?? 0) + targetQty),
      });
    }
  }

  const appliedMap = new Map<string, { warehouseId: number; productId: number; qty: number }>();
  for (const pm of priorMovements) {
    const key = `${pm.warehouseId}:${pm.productId}`;
    appliedMap.set(key, {
      warehouseId: pm.warehouseId,
      productId: pm.productId,
      qty: round2(Number(pm.appliedQty)),
    });
  }

  const allKeys = new Set([...targetMap.keys(), ...appliedMap.keys()]);
  let anyStockApplied = false;

  for (const key of allKeys) {
    const target = targetMap.get(key);
    const applied = appliedMap.get(key);
    const warehouseId = target?.warehouseId ?? applied!.warehouseId;
    const productId = target?.productId ?? applied!.productId;
    const targetQty = target?.qty ?? 0;
    const appliedQty = applied?.qty ?? 0;
    const delta = round2(targetQty - appliedQty);

    if (targetQty > 0) anyStockApplied = true;

    if (delta !== 0) {
      await applyWarehouseDelta(tx, {
        productId,
        warehouseId,
        delta,
        movementType:
          purchase.status === 'Annulé'
            ? 'ANNULATION_ACHAT'
            : delta > 0
              ? 'ACHAT'
              : 'CORRECTION',
        referenceType: 'purchase',
        referenceId: purchase.id,
        referenceNumber: purchase.purchaseNumber,
        userId: user.id,
        userName: user.fullName,
        notes:
          purchase.status === 'Annulé'
            ? `Annulation achat ${purchase.purchaseNumber}`
            : `Réception / mise à jour achat ${purchase.purchaseNumber} (${purchase.status})`,
        allowNegative: true, // reversal must always proceed if needed
      });
    }
  }

  await tx
    .update(purchases)
    .set({ stockApplied: anyStockApplied, updatedAt: new Date() })
    .where(eq(purchases.id, purchaseId));
}

// Reconcile sale stock: idempotent delta engine (Rules 2, 3, 4, 8)
export async function reconcileSaleStock(
  tx: DbTx,
  saleId: number,
  user: { id: number | null; fullName: string },
  allowOversell: boolean,
): Promise<void> {
  const saleRows = await tx.select().from(sales).where(eq(sales.id, saleId)).limit(1);
  if (saleRows.length === 0) throw new Error('Vente introuvable.');
  const sale = saleRows[0];

  const items = await tx.select().from(saleItems).where(eq(saleItems.saleId, saleId));

  const stockAffectingStatuses = new Set(['Confirmée', 'Payée', 'Partiellement payée', 'Impayée']);
  const isActive = stockAffectingStatuses.has(sale.status);

  const priorMovements = await tx
    .select({
      productId: stockMovements.productId,
      warehouseId: stockMovements.warehouseId,
      netDelta: sql<string>`COALESCE(SUM(${stockMovements.quantity}), 0)::text`,
    })
    .from(stockMovements)
    .where(
      and(
        eq(stockMovements.referenceType, 'sale'),
        eq(stockMovements.referenceId, saleId),
      ),
    )
    .groupBy(stockMovements.productId, stockMovements.warehouseId);

  // For sales, netDelta in stock_movements is negative when sold (-qty)
  const targetDeltaMap = new Map<string, { warehouseId: number; productId: number; targetNetDelta: number }>();
  if (isActive) {
    for (const item of items) {
      const key = `${sale.warehouseId}:${item.productId}`;
      const existing = targetDeltaMap.get(key);
      targetDeltaMap.set(key, {
        warehouseId: sale.warehouseId,
        productId: item.productId,
        targetNetDelta: round2((existing?.targetNetDelta ?? 0) - round2(Number(item.quantity))),
      });
    }
  }

  const appliedDeltaMap = new Map<string, { warehouseId: number; productId: number; appliedNetDelta: number }>();
  for (const pm of priorMovements) {
    const key = `${pm.warehouseId}:${pm.productId}`;
    appliedDeltaMap.set(key, {
      warehouseId: pm.warehouseId,
      productId: pm.productId,
      appliedNetDelta: round2(Number(pm.netDelta)),
    });
  }

  const allKeys = new Set([...targetDeltaMap.keys(), ...appliedDeltaMap.keys()]);
  let anyStockApplied = false;

  for (const key of allKeys) {
    const target = targetDeltaMap.get(key);
    const applied = appliedDeltaMap.get(key);
    const warehouseId = target?.warehouseId ?? applied!.warehouseId;
    const productId = target?.productId ?? applied!.productId;
    const targetNetDelta = target?.targetNetDelta ?? 0;
    const appliedNetDelta = applied?.appliedNetDelta ?? 0;
    const deltaToApply = round2(targetNetDelta - appliedNetDelta);

    if (targetNetDelta < 0) anyStockApplied = true;

    if (deltaToApply !== 0) {
      await applyWarehouseDelta(tx, {
        productId,
        warehouseId,
        delta: deltaToApply,
        movementType:
          sale.status === 'Annulée'
            ? 'ANNULATION_VENTE'
            : deltaToApply < 0
              ? 'VENTE'
              : 'CORRECTION',
        referenceType: 'sale',
        referenceId: sale.id,
        referenceNumber: sale.invoiceNumber,
        userId: user.id,
        userName: user.fullName,
        notes:
          sale.status === 'Annulée'
            ? `Annulation facture ${sale.invoiceNumber}`
            : `Facture vente ${sale.invoiceNumber} (${sale.status})`,
        allowNegative: deltaToApply > 0 ? true : allowOversell,
      });
    }
  }

  await tx
    .update(sales)
    .set({ stockApplied: anyStockApplied, updatedAt: new Date() })
    .where(eq(sales.id, saleId));
}

export async function recomputeSalePaymentStatus(tx: DbTx, saleId: number): Promise<void> {
  const saleRows = await tx.select().from(sales).where(eq(sales.id, saleId)).limit(1);
  if (saleRows.length === 0) return;
  const sale = saleRows[0];

  const payRes = await tx
    .select({ total: sql<string>`COALESCE(SUM(${payments.amount}), 0)::text` })
    .from(payments)
    .where(eq(payments.saleId, saleId));

  const paid = round2(Number(payRes[0]?.total ?? 0));
  const total = round2(Number(sale.totalAmount));

  let nextStatus = sale.status;
  if (sale.status !== 'Brouillon' && sale.status !== 'Annulée') {
    if (paid >= total && total > 0) {
      nextStatus = 'Payée';
    } else if (paid > 0) {
      nextStatus = 'Partiellement payée';
    } else if (sale.status === 'Payée' || sale.status === 'Partiellement payée') {
      nextStatus = 'Impayée';
    }
  }

  await tx
    .update(sales)
    .set({ paidAmount: fmt2(paid), status: nextStatus, updatedAt: new Date() })
    .where(eq(sales.id, saleId));
}

export async function recomputePurchasePaymentStatus(tx: DbTx, purchaseId: number): Promise<void> {
  const purchaseRows = await tx
    .select()
    .from(purchases)
    .where(eq(purchases.id, purchaseId))
    .limit(1);
  if (purchaseRows.length === 0) return;
  const purchase = purchaseRows[0];

  const payRes = await tx
    .select({ total: sql<string>`COALESCE(SUM(${payments.amount}), 0)::text` })
    .from(payments)
    .where(eq(payments.purchaseId, purchaseId));

  const paid = round2(Number(payRes[0]?.total ?? 0));
  const total = round2(Number(purchase.totalAmount));

  let paymentStatus = 'Impayée';
  if (paid >= total && total > 0) {
    paymentStatus = 'Payée';
  } else if (paid > 0) {
    paymentStatus = 'Partiellement payée';
  }

  await tx
    .update(purchases)
    .set({ paidAmount: fmt2(paid), paymentStatus, updatedAt: new Date() })
    .where(eq(purchases.id, purchaseId));
}
