import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import express, { type Response } from 'express';
import multer from 'multer';
import { and, desc, eq, gte, ilike, lte, or, sql } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  activityLogs,
  categories,
  customers,
  documents,
  expenses,
  notifications,
  payments,
  permissions,
  productImages,
  products,
  profiles,
  purchaseItems,
  purchases,
  roles,
  saleItems,
  sales,
  stockMovements,
  suppliers,
  warehouseStock,
  warehouses,
} from '../db/schema.ts';
import { ensureSeeded } from '../db/seed.ts';
import {
  ensureRbacDefaults,
  hashPassword,
  requireAuth,
  requirePermission,
  signStaffToken,
  verifyPassword,
  type AuthRequest,
} from '../middleware/auth.ts';
import { analyzeDocumentWithGemini } from '../services/geminiOcr.ts';
import {
  applyWarehouseDelta,
  fmt2,
  logActivity,
  reconcilePurchaseStock,
  reconcileSaleStock,
  recomputePurchasePaymentStatus,
  recomputeSalePaymentStatus,
  round2,
} from '../services/stockEngine.ts';

const router = express.Router();

function resolveWritableUploadBase(): string {
  if (process.env['VERCEL']) {
    return path.resolve(os.tmpdir(), 'stockpro_uploads');
  }
  const localDir = path.resolve(process.cwd(), 'uploads');
  try {
    fs.mkdirSync(localDir, { recursive: true });
    return localDir;
  } catch {
    return path.resolve(os.tmpdir(), 'stockpro_uploads');
  }
}

const BASE_UPLOAD_DIR = resolveWritableUploadBase();
const DOC_UPLOAD_DIR = path.resolve(BASE_UPLOAD_DIR, 'documents');
const IMG_UPLOAD_DIR = path.resolve(BASE_UPLOAD_DIR, 'images');
try {
  fs.mkdirSync(DOC_UPLOAD_DIR, { recursive: true });
  fs.mkdirSync(IMG_UPLOAD_DIR, { recursive: true });
} catch (err) {
  console.warn('Upload directory creation warning:', err);
}

function safeConfinedPath(baseDir: string, fileName: string): string | null {
  const cleanName = path.basename(fileName);
  const resolved = path.resolve(baseDir, cleanName);
  if (!resolved.startsWith(baseDir + path.sep)) return null;
  return resolved;
}

const docStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, DOC_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.pdf']);
    const safeExt = allowedExt.has(ext) ? ext : '.bin';
    cb(null, `doc_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const docUpload = multer({
  storage: docStorage,
  limits: { fileSize: 15 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);
    if (allowed.has(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Format non supporté. Formats acceptés : JPG, JPEG, PNG, PDF.'));
    }
  },
});

const imgStorage = multer.diskStorage({
  destination: (_req, _file, cb) => cb(null, IMG_UPLOAD_DIR),
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    const allowedExt = new Set(['.jpg', '.jpeg', '.png', '.webp']);
    const safeExt = allowedExt.has(ext) ? ext : '.png';
    cb(null, `img_${Date.now()}_${crypto.randomBytes(6).toString('hex')}${safeExt}`);
  },
});

const imgUpload = multer({
  storage: imgStorage,
  limits: { fileSize: 8 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    const allowed = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
    if (allowed.has(file.mimetype.toLowerCase())) {
      cb(null, true);
    } else {
      cb(new Error('Image non supportée (JPG, PNG, WEBP uniquement).'));
    }
  },
});

function handleRouteError(res: Response, err: unknown, fallback = 'Erreur serveur') {
  console.error(fallback, err);
  const rawMsg = err instanceof Error ? err.message : '';
  const isDomainError =
    rawMsg.includes('introuvable') ||
    rawMsg.includes('insuffisant') ||
    rawMsg.includes('existe déjà') ||
    rawMsg.includes('invalide') ||
    rawMsg.includes('requis') ||
    rawMsg.includes('non configuré') ||
    rawMsg.includes('désactivé') ||
    rawMsg.includes('Format non supporté');

  const safeMsg = isDomainError ? rawMsg : fallback;
  const status = rawMsg.includes('introuvable')
    ? 404
    : rawMsg.includes('insuffisant') ||
        rawMsg.includes('existe déjà') ||
        rawMsg.includes('invalide') ||
        rawMsg.includes('requis')
      ? 400
      : 500;
  res.status(status).json({ error: safeMsg });
}

// ==========================================
// PUBLIC AUTH ROUTES (First-run setup, Email/Password login & reset)
// ==========================================

function timingSafeTextEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest();
  const hb = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}

router.get('/auth/setup-status', async (_req, res) => {
  try {
    await ensureRbacDefaults();
    const envPasscodeConfigured = Boolean(process.env['ADMIN_PASSCODE']?.trim());
    const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(profiles);
    const totalProfiles = countRes[0]?.count ?? 0;
    res.json({
      needsAdminSetup: !envPasscodeConfigured && totalProfiles === 0,
      envPasscodeConfigured,
    });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de vérifier le statut initial.');
  }
});

router.post('/auth/setup-admin', async (req, res) => {
  try {
    if (process.env['ADMIN_PASSCODE']?.trim()) {
      res.status(409).json({
        error: 'La configuration initiale est verrouillée car un code administrateur serveur est défini.',
      });
      return;
    }

    await ensureRbacDefaults();
    const email = String(req.body?.email || '').toLowerCase().trim();
    const fullName = String(req.body?.fullName || '').trim();
    const password = String(req.body?.password || '');

    if (!email || !email.includes('@')) {
      res.status(400).json({ error: 'Adresse email valide requise.' });
      return;
    }
    if (!fullName || fullName.length < 2) {
      res.status(400).json({ error: 'Nom complet requis (minimum 2 caractères).' });
      return;
    }
    if (password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(948271)`);
      const countRes = await tx.select({ count: sql<number>`count(*)::int` }).from(profiles);
      if ((countRes[0]?.count ?? 0) > 0) {
        return { conflict: true as const };
      }

      const roleRows = await tx
        .select()
        .from(roles)
        .where(eq(roles.name, 'Administrateur'))
        .limit(1);
      const adminRole = roleRows[0];

      const [created] = await tx
        .insert(profiles)
        .values({
          uid: `admin_${crypto.randomBytes(10).toString('hex')}`,
          email,
          fullName,
          roleId: adminRole?.id ?? null,
          roleName: 'Administrateur',
          passwordHash: hashPassword(password),
          avatarUrl: '/src/assets/images/erp_admin_avatar_1797595444114.jpg',
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      await logActivity(tx, {
        userId: created.id,
        userName: created.fullName,
        action: 'Configuration initiale du compte Administrateur (Email & Mot de passe)',
        module: 'Authentification',
        entityType: 'profile',
        entityId: created.id,
        ipAddress: req.ip,
      });

      return { conflict: false as const, profile: created };
    });

    if (result.conflict) {
      res.status(409).json({
        error: 'Un compte administrateur existe déjà. Veuillez utiliser le formulaire de connexion.',
      });
      return;
    }

    const token = signStaffToken(result.profile.id, result.profile.email);
    res.status(201).json({ token });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de configurer le compte administrateur.');
  }
});

router.post('/auth/login-staff', async (req, res) => {
  try {
    await ensureRbacDefaults();
    const email = String(req.body?.email || '').toLowerCase().trim();
    const password = String(req.body?.password || '');
    if (!email || !password) {
      res.status(400).json({ error: 'Email et mot de passe requis.' });
      return;
    }

    const envPasscode = process.env['ADMIN_PASSCODE']?.trim() || '';
    const envAdminEmail = (process.env['ADMIN_EMAIL'] || '').toLowerCase().trim();

    if (envPasscode && (!envAdminEmail || email === envAdminEmail)) {
      if (timingSafeTextEqual(password, envPasscode)) {
        const existingRows = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
        let adminProfile = existingRows[0];
        if (!adminProfile) {
          const roleRows = await db
            .select()
            .from(roles)
            .where(eq(roles.name, 'Administrateur'))
            .limit(1);
          const [inserted] = await db
            .insert(profiles)
            .values({
              uid: `admin_${crypto.randomBytes(10).toString('hex')}`,
              email,
              fullName: 'Administrateur STOCK PRO',
              roleId: roleRows[0]?.id ?? null,
              roleName: 'Administrateur',
              avatarUrl: '/src/assets/images/erp_admin_avatar_1797595444114.jpg',
              isActive: true,
              lastLoginAt: new Date(),
            })
            .returning();
          adminProfile = inserted;
        } else if (adminProfile.roleName === 'Administrateur' || email === envAdminEmail) {
          if (!adminProfile.isActive) {
            res.status(403).json({ error: 'Ce compte a été désactivé par un administrateur.' });
            return;
          }
          await db.update(profiles).set({ lastLoginAt: new Date() }).where(eq(profiles.id, adminProfile.id));
        }

        if (adminProfile.roleName === 'Administrateur' || email === envAdminEmail) {
          await logActivity(db, {
            userId: adminProfile.id,
            userName: adminProfile.fullName,
            action: 'Connexion administrateur par email/mot de passe',
            module: 'Authentification',
            ipAddress: req.ip,
          });
          const token = signStaffToken(adminProfile.id, adminProfile.email);
          res.json({ token });
          return;
        }
      }
    }

    const rows = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (rows.length === 0 || !rows[0].passwordHash) {
      res.status(401).json({
        error: 'Identifiants invalides ou compte configuré via Google uniquement.',
      });
      return;
    }
    const p = rows[0];
    if (!p.isActive) {
      res.status(403).json({ error: 'Ce compte a été désactivé par un administrateur.' });
      return;
    }
    if (!p.passwordHash || !verifyPassword(password, p.passwordHash)) {
      res.status(401).json({ error: 'Mot de passe incorrect.' });
      return;
    }

    await db.update(profiles).set({ lastLoginAt: new Date() }).where(eq(profiles.id, p.id));
    await logActivity(db, {
      userId: p.id,
      userName: p.fullName,
      action: 'Connexion email et mot de passe',
      module: 'Authentification',
      ipAddress: req.ip,
    });

    const token = signStaffToken(p.id, p.email);
    res.json({ token });
  } catch (err) {
    handleRouteError(res, err, 'Échec de connexion.');
  }
});

router.post('/auth/request-reset', async (req, res) => {
  try {
    const email = String(req.body?.email || '').toLowerCase().trim();
    if (!email) {
      res.status(400).json({ error: 'Adresse email requise.' });
      return;
    }
    const rows = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (rows.length > 0 && rows[0].passwordHash) {
      const resetCode = crypto.randomInt(100000, 999999).toString();
      const resetHash = crypto.createHash('sha256').update(resetCode).digest('hex');
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
      await db
        .update(profiles)
        .set({ resetTokenHash: resetHash, resetTokenExpiresAt: expiresAt })
        .where(eq(profiles.id, rows[0].id));

      // Notify administrators inside the ERP notification center so admin can assist or audit
      await db.insert(notifications).values({
        type: 'SECURITE',
        severity: 'info',
        title: `Demande de réinitialisation : ${rows[0].fullName}`,
        message: `L'utilisateur ${email} a demandé une réinitialisation de mot de passe.`,
        entityType: 'profile',
        entityId: rows[0].id,
      });
    }
    res.json({
      message:
        'Si un compte interne correspond à cet email, une demande sécurisée a été enregistrée auprès de votre administrateur. Pour un compte Google, utilisez la réinitialisation Google.',
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors de la demande de réinitialisation.');
  }
});

// Protected uploaded image serving (product images & expense receipts)
router.get('/uploads/images/:fileName', requireAuth, (req, res) => {
  const filePath = safeConfinedPath(IMG_UPLOAD_DIR, String(req.params.fileName || ''));
  if (!filePath || !fs.existsSync(filePath)) {
    res.status(404).json({ error: 'Image introuvable.' });
    return;
  }
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.sendFile(filePath);
});

// All routes below require authentication
router.use(requireAuth);

// ==========================================
// AUTH PROFILE & BOOTSTRAP
// ==========================================

router.get('/auth/me', async (req: AuthRequest, res) => {
  try {
    await ensureSeeded(req.profile?.id);
    res.json({ profile: req.profile });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de charger le profil utilisateur.');
  }
});

router.put('/auth/profile', async (req: AuthRequest, res) => {
  try {
    const profile = req.profile!;
    const fullName = String(req.body?.fullName || profile.fullName).trim();
    const phone = req.body?.phone !== undefined ? String(req.body.phone).trim() : profile.phone;
    const newPassword = req.body?.newPassword ? String(req.body.newPassword) : '';

    const updateSet: Record<string, unknown> = {
      fullName,
      phone: phone || null,
      updatedAt: new Date(),
    };

    if (newPassword) {
      if (newPassword.length < 8) {
        res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
        return;
      }
      updateSet['passwordHash'] = hashPassword(newPassword);
    }

    const [updated] = await db
      .update(profiles)
      .set(updateSet)
      .where(eq(profiles.id, profile.id))
      .returning();

    await logActivity(db, {
      userId: profile.id,
      userName: fullName,
      action: 'Mise à jour du profil personnel',
      module: 'Profil',
    });

    res.json({
      profile: {
        ...profile,
        fullName: updated.fullName,
        phone: updated.phone,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Échec de mise à jour du profil.');
  }
});

// Image upload endpoint (products & expense receipts)
router.post('/upload/image', imgUpload.single('file'), (req: AuthRequest, res) => {
  if (!req.file) {
    res.status(400).json({ error: 'Aucun fichier image fourni.' });
    return;
  }
  res.json({
    fileName: req.file.filename,
    url: `/api/uploads/images/${req.file.filename}`,
  });
});

// ==========================================
// DASHBOARD
// ==========================================

router.get('/dashboard', requirePermission('dashboard.view'), async (req: AuthRequest, res) => {
  try {
    await ensureSeeded(req.profile?.id);

    const allProducts = await db.select().from(products);
    const allCategories = await db.select().from(categories);
    const allCustomers = await db.select().from(customers);
    const allSuppliers = await db.select().from(suppliers);
    const allSales = await db.select().from(sales).orderBy(desc(sales.saleDate), desc(sales.id));
    const allPurchases = await db
      .select()
      .from(purchases)
      .orderBy(desc(purchases.purchaseDate), desc(purchases.id));
    const allExpenses = await db.select().from(expenses);
    const allPayments = await db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.id));

    const todayStr = new Date().toISOString().slice(0, 10);
    const currentMonth = todayStr.slice(0, 7);

    const totalProducts = allProducts.length;
    let totalStockValue = 0;
    let lowStockCount = 0;
    let outOfStockCount = 0;

    const catMap = new Map<number, { name: string; color: string; value: number; qty: number }>();
    for (const c of allCategories) {
      catMap.set(c.id, { name: c.name, color: c.color || '#0F766E', value: 0, qty: 0 });
    }

    for (const p of allProducts) {
      const qty = Number(p.currentQuantity);
      const val = qty * Number(p.purchasePrice);
      totalStockValue += val;
      if (qty <= 0) {
        outOfStockCount++;
      } else if (qty <= Number(p.minStockThreshold)) {
        lowStockCount++;
      }
      if (p.categoryId && catMap.has(p.categoryId)) {
        const entry = catMap.get(p.categoryId)!;
        entry.value += val;
        entry.qty += qty;
      }
    }

    const activeSales = allSales.filter((s) => s.status !== 'Brouillon' && s.status !== 'Annulée');
    const activePurchases = allPurchases.filter((p) => p.status !== 'Brouillon' && p.status !== 'Annulé');

    const totalRevenue = activeSales.reduce((acc, s) => acc + Number(s.totalAmount), 0);
    const todaySales = activeSales
      .filter((s) => s.saleDate === todayStr)
      .reduce((acc, s) => acc + Number(s.totalAmount), 0);
    const monthPurchases = activePurchases
      .filter((p) => p.purchaseDate.startsWith(currentMonth))
      .reduce((acc, p) => acc + Number(p.totalAmount), 0);

    const unpaidInvoicesList = activeSales.filter(
      (s) => Number(s.totalAmount) - Number(s.paidAmount) > 0.01,
    );
    const unpaidInvoicesCount = unpaidInvoicesList.length;
    const customerDebts = unpaidInvoicesList.reduce(
      (acc, s) => acc + Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
      0,
    );
    const supplierDebts = activePurchases.reduce(
      (acc, p) => acc + Math.max(0, Number(p.totalAmount) - Number(p.paidAmount)),
      0,
    );

    // Estimated profit: (total active sales HT - COGS of sold items - operating expenses)
    const soldItemsRows = await db
      .select({
        productId: saleItems.productId,
        quantity: saleItems.quantity,
        totalPrice: saleItems.totalPrice,
        purchasePrice: products.purchasePrice,
        saleStatus: sales.status,
        productName: products.name,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .innerJoin(products, eq(saleItems.productId, products.id));

    let totalSalesHT = 0;
    let totalCogs = 0;
    const productSalesAgg = new Map<number, { name: string; qty: number; revenue: number }>();

    for (const row of soldItemsRows) {
      if (row.saleStatus === 'Brouillon' || row.saleStatus === 'Annulée') continue;
      const qty = Number(row.quantity);
      const rev = Number(row.totalPrice);
      const cogs = qty * Number(row.purchasePrice);
      totalSalesHT += rev;
      totalCogs += cogs;
      const cur = productSalesAgg.get(row.productId) || { name: row.productName, qty: 0, revenue: 0 };
      cur.qty += qty;
      cur.revenue += rev;
      productSalesAgg.set(row.productId, cur);
    }

    const totalExpenses = allExpenses.reduce((acc, e) => acc + Number(e.amount), 0);
    const estimatedProfit = round2(totalSalesHT - totalCogs - totalExpenses);

    // Monthly charts (last 6 months + current)
    const monthLabels = ['Juil', 'Août', 'Sept', 'Oct', 'Nov', 'Déc'];
    const monthKeys = ['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
    const monthlySeries = monthKeys.map((ym, idx) => {
      const salesSum = activeSales
        .filter((s) => s.saleDate.startsWith(ym))
        .reduce((a, s) => a + Number(s.totalAmount), 0);
      const purchasesSum = activePurchases
        .filter((p) => p.purchaseDate.startsWith(ym))
        .reduce((a, p) => a + Number(p.totalAmount), 0);
      return {
        month: monthLabels[idx],
        ventes: round2(salesSum),
        achats: round2(purchasesSum),
        ca: round2(salesSum),
      };
    });

    const topProducts = Array.from(productSalesAgg.values())
      .sort((a, b) => b.revenue - a.revenue)
      .slice(0, 6)
      .map((item) => ({
        name: item.name.length > 26 ? `${item.name.slice(0, 24)}…` : item.name,
        quantite: round2(item.qty),
        ca: round2(item.revenue),
      }));

    const stockByCategory = Array.from(catMap.values()).map((c) => ({
      name: c.name,
      value: round2(c.value),
      qty: round2(c.qty),
      color: c.color,
    }));

    const custNameMap = new Map(allCustomers.map((c) => [c.id, c.companyName || c.name]));
    const supNameMap = new Map(allSuppliers.map((s) => [s.id, s.companyName]));

    const recentMovements = await db
      .select({
        id: stockMovements.id,
        productName: products.name,
        sku: products.sku,
        warehouseName: warehouses.name,
        quantity: stockMovements.quantity,
        movementType: stockMovements.movementType,
        referenceNumber: stockMovements.referenceNumber,
        userName: stockMovements.userName,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(products, eq(stockMovements.productId, products.id))
      .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
      .orderBy(desc(stockMovements.createdAt))
      .limit(6);

    res.json({
      kpis: {
        totalProducts,
        totalStockValue: round2(totalStockValue),
        totalRevenue: round2(totalRevenue),
        todaySales: round2(todaySales),
        monthPurchases: round2(monthPurchases),
        estimatedProfit,
        customersCount: allCustomers.length,
        suppliersCount: allSuppliers.length,
        lowStockCount,
        outOfStockCount,
        unpaidInvoicesCount,
        customerDebts: round2(customerDebts),
        supplierDebts: round2(supplierDebts),
      },
      charts: {
        monthlySeries,
        topProducts,
        stockByCategory,
      },
      recent: {
        sales: allSales.slice(0, 5).map((s) => ({
          id: s.id,
          invoiceNumber: s.invoiceNumber,
          customerName: custNameMap.get(s.customerId) || 'Client',
          saleDate: s.saleDate,
          totalAmount: Number(s.totalAmount),
          status: s.status,
        })),
        purchases: allPurchases.slice(0, 5).map((p) => ({
          id: p.id,
          purchaseNumber: p.purchaseNumber,
          supplierName: supNameMap.get(p.supplierId) || 'Fournisseur',
          purchaseDate: p.purchaseDate,
          totalAmount: Number(p.totalAmount),
          status: p.status,
        })),
        movements: recentMovements,
        payments: allPayments.slice(0, 5).map((p) => ({
          id: p.id,
          paymentNumber: p.paymentNumber,
          paymentType: p.paymentType,
          amount: Number(p.amount),
          paymentMethod: p.paymentMethod,
          paymentDate: p.paymentDate,
          partyName: p.customerId
            ? custNameMap.get(p.customerId) || 'Client'
            : p.supplierId
              ? supNameMap.get(p.supplierId) || 'Fournisseur'
              : '—',
        })),
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors du chargement du tableau de bord.');
  }
});

// ==========================================
// CATEGORIES & PRODUCTS
// ==========================================

router.get('/categories', requirePermission('products.view'), async (_req, res) => {
  try {
    const rows = await db.select().from(categories).orderBy(categories.name);
    res.json({ categories: rows });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement catégories.');
  }
});

router.post('/categories', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Le nom de catégorie est obligatoire.' });
      return;
    }
    const [created] = await db
      .insert(categories)
      .values({
        name,
        description: req.body?.description ? String(req.body.description) : null,
        color: req.body?.color ? String(req.body.color) : '#0F766E',
      })
      .returning();
    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Création catégorie ${name}`,
      module: 'Produits',
      entityType: 'category',
      entityId: created.id,
    });
    res.status(201).json({ category: created });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de créer la catégorie.');
  }
});

router.delete('/categories/:id', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(categories).where(eq(categories.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de supprimer la catégorie.');
  }
});

router.get('/products', requirePermission('products.view'), async (req, res) => {
  try {
    const search = String(req.query.search || '').trim();
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const stockStatus = String(req.query.stockStatus || 'all');

    const allCats = await db.select().from(categories);
    const allSups = await db.select().from(suppliers);
    const allWh = await db.select().from(warehouses);
    const whStocks = await db.select().from(warehouseStock);

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const supMap = new Map(allSups.map((s) => [s.id, s.companyName]));
    const whNameMap = new Map(allWh.map((w) => [w.id, w.name]));

    let rows = await db.select().from(products).orderBy(desc(products.id));

    if (search) {
      const q = search.toLowerCase();
      rows = rows.filter(
        (p) =>
          p.name.toLowerCase().includes(q) ||
          p.sku.toLowerCase().includes(q) ||
          (p.barcode && p.barcode.toLowerCase().includes(q)) ||
          (p.brand && p.brand.toLowerCase().includes(q)),
      );
    }

    if (categoryId) {
      rows = rows.filter((p) => p.categoryId === categoryId);
    }

    if (stockStatus === 'low') {
      rows = rows.filter(
        (p) => Number(p.currentQuantity) > 0 && Number(p.currentQuantity) <= Number(p.minStockThreshold),
      );
    } else if (stockStatus === 'out') {
      rows = rows.filter((p) => Number(p.currentQuantity) <= 0);
    } else if (stockStatus === 'ok') {
      rows = rows.filter((p) => Number(p.currentQuantity) > Number(p.minStockThreshold));
    }

    const enriched = rows.map((p) => {
      const stockBreakdown = whStocks
        .filter((ws) => ws.productId === p.id)
        .map((ws) => ({
          warehouseId: ws.warehouseId,
          warehouseName: whNameMap.get(ws.warehouseId) || `Entrepôt #${ws.warehouseId}`,
          quantity: Number(ws.quantity),
        }));
      return {
        ...p,
        categoryName: p.categoryId ? catMap.get(p.categoryId) || '—' : '—',
        supplierName: p.supplierId ? supMap.get(p.supplierId) || '—' : '—',
        stockBreakdown,
      };
    });

    res.json({ products: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des produits.');
  }
});

router.get('/products/:id', requirePermission('products.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const prodRows = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (prodRows.length === 0) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }
    const p = prodRows[0];
    const imgs = await db.select().from(productImages).where(eq(productImages.productId, id));
    const whStocks = await db
      .select({
        warehouseId: warehouseStock.warehouseId,
        warehouseName: warehouses.name,
        warehouseCode: warehouses.code,
        quantity: warehouseStock.quantity,
      })
      .from(warehouseStock)
      .innerJoin(warehouses, eq(warehouseStock.warehouseId, warehouses.id))
      .where(eq(warehouseStock.productId, id));

    const movements = await db
      .select({
        id: stockMovements.id,
        warehouseName: warehouses.name,
        quantity: stockMovements.quantity,
        previousQuantity: stockMovements.previousQuantity,
        newQuantity: stockMovements.newQuantity,
        movementType: stockMovements.movementType,
        referenceNumber: stockMovements.referenceNumber,
        userName: stockMovements.userName,
        notes: stockMovements.notes,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
      .where(eq(stockMovements.productId, id))
      .orderBy(desc(stockMovements.createdAt));

    res.json({ product: p, images: imgs, warehouseStocks: whStocks, movements });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement fiche produit.');
  }
});

router.post('/products', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const sku = String(b.sku || '').trim().toUpperCase();
    if (!name || !sku) {
      res.status(400).json({ error: 'Le nom et la référence unique (SKU) sont obligatoires.' });
      return;
    }

    const dupSku = await db.select().from(products).where(eq(products.sku, sku)).limit(1);
    if (dupSku.length > 0) {
      res.status(409).json({ error: `La référence SKU "${sku}" existe déjà.` });
      return;
    }

    const barcode = b.barcode ? String(b.barcode).trim() : null;
    if (barcode) {
      const dupBarcode = await db.select().from(products).where(eq(products.barcode, barcode)).limit(1);
      if (dupBarcode.length > 0) {
        res.status(409).json({ error: `Le code-barres "${barcode}" est déjà utilisé par un autre produit.` });
        return;
      }
    }

    const initialQty = round2(Number(b.currentQuantity || 0));
    const warehouseId = b.warehouseId ? Number(b.warehouseId) : null;

    const created = await db.transaction(async (tx) => {
      const [prod] = await tx
        .insert(products)
        .values({
          name,
          sku,
          barcode,
          imageUrl: b.imageUrl ? String(b.imageUrl) : null,
          categoryId: b.categoryId ? Number(b.categoryId) : null,
          supplierId: b.supplierId ? Number(b.supplierId) : null,
          brand: b.brand ? String(b.brand) : null,
          description: b.description ? String(b.description) : null,
          purchasePrice: fmt2(Number(b.purchasePrice || 0)),
          wholesalePrice: fmt2(Number(b.wholesalePrice || 0)),
          retailPrice: fmt2(Number(b.retailPrice || 0)),
          minSellingPrice: fmt2(Number(b.minSellingPrice || 0)),
          currentQuantity: '0.00',
          minStockThreshold: fmt2(Number(b.minStockThreshold ?? 10)),
          unit: b.unit ? String(b.unit) : 'Pièce',
        })
        .returning();

      if (b.imageUrl) {
        await tx.insert(productImages).values({
          productId: prod.id,
          url: String(b.imageUrl),
          isPrimary: true,
        });
      }

      if (initialQty > 0) {
        let targetWhId = warehouseId;
        if (!targetWhId) {
          const defWh = await tx.select().from(warehouses).orderBy(desc(warehouses.isDefault)).limit(1);
          targetWhId = defWh[0]?.id;
        }
        if (targetWhId) {
          await applyWarehouseDelta(tx, {
            productId: prod.id,
            warehouseId: targetWhId,
            delta: initialQty,
            movementType: 'ENTREE',
            referenceType: 'manual',
            referenceNumber: 'STOCK-INIT',
            userId: req.profile!.id,
            userName: req.profile!.fullName,
            notes: `Stock initial à la création du produit ${sku}`,
          });
        }
      }

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Création produit ${sku} (${name})`,
        module: 'Produits',
        entityType: 'product',
        entityId: prod.id,
      });

      const refreshed = await tx.select().from(products).where(eq(products.id, prod.id)).limit(1);
      return refreshed[0];
    });

    res.status(201).json({ product: created });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de créer le produit.');
  }
});

router.put('/products/:id', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const existing = await db.select().from(products).where(eq(products.id, id)).limit(1);
    if (existing.length === 0) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }

    const sku = String(b.sku || existing[0].sku).trim().toUpperCase();
    if (sku !== existing[0].sku) {
      const dupSku = await db.select().from(products).where(eq(products.sku, sku)).limit(1);
      if (dupSku.length > 0) {
        res.status(409).json({ error: `La référence SKU "${sku}" existe déjà.` });
        return;
      }
    }

    const barcode = b.barcode !== undefined ? (b.barcode ? String(b.barcode).trim() : null) : existing[0].barcode;
    if (barcode && barcode !== existing[0].barcode) {
      const dupBc = await db.select().from(products).where(eq(products.barcode, barcode)).limit(1);
      if (dupBc.length > 0) {
        res.status(409).json({ error: `Le code-barres "${barcode}" existe déjà.` });
        return;
      }
    }

    // Notice Rule 5/6: Never modify currentQuantity directly via product edit! Stock changes go through movements.
    const [updated] = await db
      .update(products)
      .set({
        name: b.name ? String(b.name).trim() : existing[0].name,
        sku,
        barcode,
        imageUrl: b.imageUrl !== undefined ? (b.imageUrl ? String(b.imageUrl) : null) : existing[0].imageUrl,
        categoryId: b.categoryId !== undefined ? (b.categoryId ? Number(b.categoryId) : null) : existing[0].categoryId,
        supplierId: b.supplierId !== undefined ? (b.supplierId ? Number(b.supplierId) : null) : existing[0].supplierId,
        brand: b.brand !== undefined ? (b.brand ? String(b.brand) : null) : existing[0].brand,
        description: b.description !== undefined ? (b.description ? String(b.description) : null) : existing[0].description,
        purchasePrice: b.purchasePrice !== undefined ? fmt2(Number(b.purchasePrice)) : existing[0].purchasePrice,
        wholesalePrice: b.wholesalePrice !== undefined ? fmt2(Number(b.wholesalePrice)) : existing[0].wholesalePrice,
        retailPrice: b.retailPrice !== undefined ? fmt2(Number(b.retailPrice)) : existing[0].retailPrice,
        minSellingPrice: b.minSellingPrice !== undefined ? fmt2(Number(b.minSellingPrice)) : existing[0].minSellingPrice,
        minStockThreshold: b.minStockThreshold !== undefined ? fmt2(Number(b.minStockThreshold)) : existing[0].minStockThreshold,
        unit: b.unit ? String(b.unit) : existing[0].unit,
        updatedAt: new Date(),
      })
      .where(eq(products.id, id))
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Modification produit ${updated.sku}`,
      module: 'Produits',
      entityType: 'product',
      entityId: updated.id,
    });

    res.json({ product: updated });
  } catch (err) {
    handleRouteError(res, err, 'Échec de modification du produit.');
  }
});

router.delete('/products/:id', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const usedPurchase = await db.select().from(purchaseItems).where(eq(purchaseItems.productId, id)).limit(1);
    const usedSale = await db.select().from(saleItems).where(eq(saleItems.productId, id)).limit(1);
    if (usedPurchase.length > 0 || usedSale.length > 0) {
      res.status(400).json({
        error: 'Ce produit est lié à des factures ou achats existants et ne peut pas être supprimé.',
      });
      return;
    }
    const [deleted] = await db.delete(products).where(eq(products.id, id)).returning();
    if (!deleted) {
      res.status(404).json({ error: 'Produit introuvable.' });
      return;
    }
    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Suppression produit ${deleted.sku}`,
      module: 'Produits',
      entityType: 'product',
      entityId: id,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de supprimer le produit.');
  }
});

router.post('/products/import', requirePermission('products.manage'), async (req: AuthRequest, res) => {
  try {
    const rows = Array.isArray(req.body?.items) ? req.body.items : [];
    if (rows.length === 0) {
      res.status(400).json({ error: 'Aucune ligne valide à importer.' });
      return;
    }

    const allCats = await db.select().from(categories);
    const allWh = await db.select().from(warehouses).orderBy(desc(warehouses.isDefault));
    const defaultWhId = allWh[0]?.id;

    let createdCount = 0;
    let skippedCount = 0;
    const errors: string[] = [];

    await db.transaction(async (tx) => {
      for (const r of rows) {
        const name = String(r.name || r.nom || '').trim();
        const sku = String(r.sku || r.reference || '').trim().toUpperCase();
        if (!name || !sku) {
          skippedCount++;
          continue;
        }
        const dup = await tx.select().from(products).where(eq(products.sku, sku)).limit(1);
        if (dup.length > 0) {
          skippedCount++;
          errors.push(`SKU ignoré (déjà existant) : ${sku}`);
          continue;
        }

        const catName = String(r.category || r.categorie || '').trim().toLowerCase();
        const matchedCat = allCats.find((c) => c.name.toLowerCase() === catName);
        const qty = round2(Number(r.quantity || r.quantite || 0));

        const [prod] = await tx
          .insert(products)
          .values({
            name,
            sku,
            barcode: r.barcode ? String(r.barcode).trim() : null,
            categoryId: matchedCat?.id ?? null,
            brand: r.brand ? String(r.brand) : null,
            purchasePrice: fmt2(Number(r.purchasePrice || r.prixAchat || 0)),
            wholesalePrice: fmt2(Number(r.wholesalePrice || r.prixGros || 0)),
            retailPrice: fmt2(Number(r.retailPrice || r.prixDetail || 0)),
            minSellingPrice: fmt2(Number(r.minSellingPrice || r.prixMin || 0)),
            currentQuantity: '0.00',
            minStockThreshold: fmt2(Number(r.minStockThreshold || r.seuilMin || 10)),
            unit: r.unit ? String(r.unit) : 'Pièce',
          })
          .returning();

        if (qty > 0 && defaultWhId) {
          await applyWarehouseDelta(tx, {
            productId: prod.id,
            warehouseId: defaultWhId,
            delta: qty,
            movementType: 'ENTREE',
            referenceType: 'manual',
            referenceNumber: 'IMPORT-EXCEL',
            userId: req.profile!.id,
            userName: req.profile!.fullName,
            notes: `Import Excel/CSV (${sku})`,
          });
        }
        createdCount++;
      }

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Import catalogue : ${createdCount} créés, ${skippedCount} ignorés`,
        module: 'Produits',
      });
    });

    res.json({ createdCount, skippedCount, errors });
  } catch (err) {
    handleRouteError(res, err, "Erreur lors de l'importation des produits.");
  }
});

// ==========================================
// STOCK MOVEMENTS & WAREHOUSES
// ==========================================

router.get('/stock/movements', requirePermission('stock.view'), async (req, res) => {
  try {
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;
    const movementType = req.query.movementType ? String(req.query.movementType) : null;

    const rows = await db
      .select({
        id: stockMovements.id,
        productId: stockMovements.productId,
        productName: products.name,
        sku: products.sku,
        unit: products.unit,
        warehouseId: stockMovements.warehouseId,
        warehouseName: warehouses.name,
        targetWarehouseId: stockMovements.targetWarehouseId,
        quantity: stockMovements.quantity,
        previousQuantity: stockMovements.previousQuantity,
        newQuantity: stockMovements.newQuantity,
        movementType: stockMovements.movementType,
        referenceType: stockMovements.referenceType,
        referenceNumber: stockMovements.referenceNumber,
        userName: stockMovements.userName,
        notes: stockMovements.notes,
        createdAt: stockMovements.createdAt,
      })
      .from(stockMovements)
      .innerJoin(products, eq(stockMovements.productId, products.id))
      .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
      .orderBy(desc(stockMovements.createdAt))
      .limit(400);

    const filtered = rows.filter((r) => {
      if (productId && r.productId !== productId) return false;
      if (warehouseId && r.warehouseId !== warehouseId) return false;
      if (movementType && movementType !== 'all' && r.movementType !== movementType) return false;
      return true;
    });

    res.json({ movements: filtered });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement mouvements de stock.');
  }
});

router.post('/stock/adjust', requirePermission('stock.adjust'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const productId = Number(b.productId);
    const warehouseId = Number(b.warehouseId);
    const actionType = String(b.actionType || 'ENTREE'); // 'ENTREE' | 'SORTIE' | 'AJUSTEMENT' | 'CORRECTION'
    const quantityInput = Number(b.quantity);
    const notes = String(b.notes || '').trim();

    if (!productId || !warehouseId || Number.isNaN(quantityInput)) {
      res.status(400).json({ error: 'Produit, entrepôt et quantité valides requis.' });
      return;
    }

    const result = await db.transaction(async (tx) => {
      const existingWs = await tx
        .select()
        .from(warehouseStock)
        .where(and(eq(warehouseStock.warehouseId, warehouseId), eq(warehouseStock.productId, productId)))
        .limit(1);
      const currentQty = existingWs.length > 0 ? round2(Number(existingWs[0].quantity)) : 0;

      let delta = 0;
      if (actionType === 'ENTREE') {
        if (quantityInput <= 0) throw new Error('La quantité doit être positive pour une entrée.');
        delta = quantityInput;
      } else if (actionType === 'SORTIE') {
        if (quantityInput <= 0) throw new Error('La quantité doit être positive pour une sortie.');
        delta = -quantityInput;
      } else if (actionType === 'AJUSTEMENT' || actionType === 'CORRECTION') {
        if (quantityInput < 0) throw new Error('Le nouveau stock cible ne peut pas être négatif.');
        delta = round2(quantityInput - currentQty);
      } else {
        throw new Error('Type de mouvement invalide.');
      }

      if (delta === 0) {
        throw new Error('Aucun changement de quantité détecté.');
      }

      const moved = await applyWarehouseDelta(tx, {
        productId,
        warehouseId,
        delta,
        movementType: actionType,
        referenceType: 'manual',
        referenceNumber: `MVT-${Date.now().toString().slice(-6)}`,
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        notes: notes || `Mouvement manuel (${actionType})`,
      });

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `${actionType} stock produit #${productId} (${delta > 0 ? '+' : ''}${delta})`,
        module: 'Stock',
        entityType: 'product',
        entityId: productId,
      });

      return moved;
    });

    res.json({ ok: true, result });
  } catch (err) {
    handleRouteError(res, err, "Erreur lors de l'ajustement du stock.");
  }
});

router.post('/stock/transfer', requirePermission('stock.adjust'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const productId = Number(b.productId);
    const sourceWarehouseId = Number(b.sourceWarehouseId);
    const targetWarehouseId = Number(b.targetWarehouseId);
    const quantity = round2(Number(b.quantity));
    const notes = String(b.notes || '').trim();

    if (!productId || !sourceWarehouseId || !targetWarehouseId || quantity <= 0) {
      res.status(400).json({ error: 'Paramètres de transfert invalides.' });
      return;
    }
    if (sourceWarehouseId === targetWarehouseId) {
      res.status(400).json({ error: 'Les entrepôts source et destination doivent être différents.' });
      return;
    }

    await db.transaction(async (tx) => {
      const refNum = `TRF-${Date.now().toString().slice(-6)}`;
      await applyWarehouseDelta(tx, {
        productId,
        warehouseId: sourceWarehouseId,
        targetWarehouseId,
        delta: -quantity,
        movementType: 'TRANSFERT_SORTIE',
        referenceType: 'transfer',
        referenceNumber: refNum,
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        notes: notes || `Transfert sortant vers entrepôt #${targetWarehouseId}`,
      });

      await applyWarehouseDelta(tx, {
        productId,
        warehouseId: targetWarehouseId,
        targetWarehouseId: sourceWarehouseId,
        delta: quantity,
        movementType: 'TRANSFERT_ENTREE',
        referenceType: 'transfer',
        referenceNumber: refNum,
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        notes: notes || `Transfert entrant depuis entrepôt #${sourceWarehouseId}`,
      });

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Transfert stock (${quantity} unités) #${sourceWarehouseId} -> #${targetWarehouseId}`,
        module: 'Entrepôts',
        entityType: 'product',
        entityId: productId,
      });
    });

    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors du transfert entre entrepôts.');
  }
});

router.get('/warehouses', requirePermission('stock.view'), async (_req, res) => {
  try {
    const whs = await db.select().from(warehouses).orderBy(desc(warehouses.isDefault), warehouses.id);
    const wsRows = await db
      .select({
        warehouseId: warehouseStock.warehouseId,
        productId: warehouseStock.productId,
        quantity: warehouseStock.quantity,
        productName: products.name,
        sku: products.sku,
        unit: products.unit,
        purchasePrice: products.purchasePrice,
        wholesalePrice: products.wholesalePrice,
        minStockThreshold: products.minStockThreshold,
      })
      .from(warehouseStock)
      .innerJoin(products, eq(warehouseStock.productId, products.id));

    const enriched = whs.map((w) => {
      const items = wsRows.filter((r) => r.warehouseId === w.id);
      const totalUnits = items.reduce((a, r) => a + Number(r.quantity), 0);
      const valuation = items.reduce((a, r) => a + Number(r.quantity) * Number(r.purchasePrice), 0);
      const distinctProducts = items.filter((r) => Number(r.quantity) > 0).length;
      return {
        ...w,
        totalUnits: round2(totalUnits),
        valuation: round2(valuation),
        distinctProducts,
        inventory: items,
      };
    });

    res.json({ warehouses: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement entrepôts.');
  }
});

router.post('/warehouses', requirePermission('warehouses.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    const code = String(b.code || '').trim().toUpperCase();
    if (!name || !code) {
      res.status(400).json({ error: 'Nom et code entrepôt obligatoires.' });
      return;
    }
    const [created] = await db
      .insert(warehouses)
      .values({
        name,
        code,
        address: b.address ? String(b.address) : null,
        city: b.city ? String(b.city) : null,
        managerName: b.managerName ? String(b.managerName) : null,
        phone: b.phone ? String(b.phone) : null,
        isDefault: Boolean(b.isDefault),
        isActive: b.isActive !== false,
      })
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Création entrepôt ${name} (${code})`,
      module: 'Entrepôts',
      entityType: 'warehouse',
      entityId: created.id,
    });
    res.status(201).json({ warehouse: created });
  } catch (err) {
    handleRouteError(res, err, "Impossible de créer l'entrepôt.");
  }
});

router.put('/warehouses/:id', requirePermission('warehouses.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const [updated] = await db
      .update(warehouses)
      .set({
        name: b.name ? String(b.name).trim() : undefined,
        code: b.code ? String(b.code).trim().toUpperCase() : undefined,
        address: b.address !== undefined ? String(b.address) : undefined,
        city: b.city !== undefined ? String(b.city) : undefined,
        managerName: b.managerName !== undefined ? String(b.managerName) : undefined,
        phone: b.phone !== undefined ? String(b.phone) : undefined,
        isActive: b.isActive !== undefined ? Boolean(b.isActive) : undefined,
      })
      .where(eq(warehouses.id, id))
      .returning();
    res.json({ warehouse: updated });
  } catch (err) {
    handleRouteError(res, err, "Impossible de modifier l'entrepôt.");
  }
});

// ==========================================
// SUPPLIERS & CUSTOMERS (CRM)
// ==========================================

router.get('/suppliers', requirePermission('purchases.view'), async (req, res) => {
  try {
    const search = String(req.query.search || '').toLowerCase().trim();
    const sups = await db.select().from(suppliers).orderBy(suppliers.companyName);
    const allPurchases = await db.select().from(purchases);
    const allPayments = await db.select().from(payments);

    const enriched = sups
      .filter((s) => {
        if (!search) return true;
        return (
          s.companyName.toLowerCase().includes(search) ||
          (s.contactPerson || '').toLowerCase().includes(search) ||
          (s.city || '').toLowerCase().includes(search)
        );
      })
      .map((s) => {
        const supPurchases = allPurchases.filter(
          (p) => p.supplierId === s.id && p.status !== 'Brouillon' && p.status !== 'Annulé',
        );
        const totalPurchased = supPurchases.reduce((a, p) => a + Number(p.totalAmount), 0);
        const totalPaid = supPurchases.reduce((a, p) => a + Number(p.paidAmount), 0);
        const debt = Math.max(0, totalPurchased - totalPaid);
        const paymentsCount = allPayments.filter((pay) => pay.supplierId === s.id).length;
        return {
          ...s,
          purchasesCount: supPurchases.length,
          paymentsCount,
          totalPurchased: round2(totalPurchased),
          totalPaid: round2(totalPaid),
          outstandingDebt: round2(debt),
        };
      });

    res.json({ suppliers: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement fournisseurs.');
  }
});

router.get('/suppliers/:id', requirePermission('purchases.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(suppliers).where(eq(suppliers.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Fournisseur introuvable.' });
      return;
    }
    const supPurchases = await db
      .select()
      .from(purchases)
      .where(eq(purchases.supplierId, id))
      .orderBy(desc(purchases.purchaseDate));
    const supPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.supplierId, id))
      .orderBy(desc(payments.paymentDate));
    const supDocs = await db
      .select()
      .from(documents)
      .where(eq(documents.supplierId, id))
      .orderBy(desc(documents.createdAt));

    res.json({
      supplier: rows[0],
      purchases: supPurchases,
      payments: supPayments,
      documents: supDocs,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur fiche fournisseur.');
  }
});

router.post('/suppliers', requirePermission('suppliers.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const companyName = String(b.companyName || '').trim();
    if (!companyName) {
      res.status(400).json({ error: 'La raison sociale est obligatoire.' });
      return;
    }
    const [created] = await db
      .insert(suppliers)
      .values({
        companyName,
        contactPerson: b.contactPerson ? String(b.contactPerson) : null,
        phone: b.phone ? String(b.phone) : null,
        email: b.email ? String(b.email) : null,
        address: b.address ? String(b.address) : null,
        city: b.city ? String(b.city) : null,
        taxId: b.taxId ? String(b.taxId) : null,
        notes: b.notes ? String(b.notes) : null,
      })
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Création fournisseur ${companyName}`,
      module: 'Fournisseurs',
      entityType: 'supplier',
      entityId: created.id,
    });
    res.status(201).json({ supplier: created });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de créer le fournisseur.');
  }
});

router.put('/suppliers/:id', requirePermission('suppliers.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const [updated] = await db
      .update(suppliers)
      .set({
        companyName: b.companyName ? String(b.companyName).trim() : undefined,
        contactPerson: b.contactPerson !== undefined ? String(b.contactPerson) : undefined,
        phone: b.phone !== undefined ? String(b.phone) : undefined,
        email: b.email !== undefined ? String(b.email) : undefined,
        address: b.address !== undefined ? String(b.address) : undefined,
        city: b.city !== undefined ? String(b.city) : undefined,
        taxId: b.taxId !== undefined ? String(b.taxId) : undefined,
        notes: b.notes !== undefined ? String(b.notes) : undefined,
        updatedAt: new Date(),
      })
      .where(eq(suppliers.id, id))
      .returning();
    res.json({ supplier: updated });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de modifier le fournisseur.');
  }
});

router.delete('/suppliers/:id', requirePermission('suppliers.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const linked = await db.select().from(purchases).where(eq(purchases.supplierId, id)).limit(1);
    if (linked.length > 0) {
      res.status(400).json({ error: 'Ce fournisseur possède des achats enregistrés et ne peut être supprimé.' });
      return;
    }
    await db.delete(suppliers).where(eq(suppliers.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Suppression fournisseur impossible.');
  }
});

router.get('/customers', requirePermission('sales.view'), async (req, res) => {
  try {
    const search = String(req.query.search || '').toLowerCase().trim();
    const custs = await db.select().from(customers).orderBy(customers.name);
    const allSales = await db.select().from(sales);
    const allPayments = await db.select().from(payments);

    const enriched = custs
      .filter((c) => {
        if (!search) return true;
        return (
          c.name.toLowerCase().includes(search) ||
          (c.companyName || '').toLowerCase().includes(search) ||
          (c.city || '').toLowerCase().includes(search) ||
          (c.phone || '').toLowerCase().includes(search)
        );
      })
      .map((c) => {
        const custSales = allSales.filter(
          (s) => s.customerId === c.id && s.status !== 'Brouillon' && s.status !== 'Annulée',
        );
        const totalPurchased = custSales.reduce((a, s) => a + Number(s.totalAmount), 0);
        const totalPaid = custSales.reduce((a, s) => a + Number(s.paidAmount), 0);
        const balance = Math.max(0, totalPurchased - totalPaid);
        const paymentsCount = allPayments.filter((p) => p.customerId === c.id).length;
        return {
          ...c,
          invoicesCount: custSales.length,
          paymentsCount,
          totalPurchased: round2(totalPurchased),
          totalPaid: round2(totalPaid),
          outstandingBalance: round2(balance),
        };
      });

    res.json({ customers: enriched });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement clients.');
  }
});

router.get('/customers/:id', requirePermission('sales.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(customers).where(eq(customers.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Client introuvable.' });
      return;
    }
    const custSales = await db
      .select()
      .from(sales)
      .where(eq(sales.customerId, id))
      .orderBy(desc(sales.saleDate));
    const custPayments = await db
      .select()
      .from(payments)
      .where(eq(payments.customerId, id))
      .orderBy(desc(payments.paymentDate));
    const custDocs = await db
      .select()
      .from(documents)
      .where(eq(documents.customerId, id))
      .orderBy(desc(documents.createdAt));

    res.json({
      customer: rows[0],
      sales: custSales,
      payments: custPayments,
      documents: custDocs,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur fiche client.');
  }
});

router.post('/customers', requirePermission('customers.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const name = String(b.name || '').trim();
    if (!name) {
      res.status(400).json({ error: 'Le nom du client est obligatoire.' });
      return;
    }
    const [created] = await db
      .insert(customers)
      .values({
        name,
        companyName: b.companyName ? String(b.companyName) : null,
        phone: b.phone ? String(b.phone) : null,
        email: b.email ? String(b.email) : null,
        address: b.address ? String(b.address) : null,
        city: b.city ? String(b.city) : null,
        taxId: b.taxId ? String(b.taxId) : null,
        notes: b.notes ? String(b.notes) : null,
      })
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Création client ${b.companyName || name}`,
      module: 'Clients',
      entityType: 'customer',
      entityId: created.id,
    });
    res.status(201).json({ customer: created });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de créer le client.');
  }
});

router.put('/customers/:id', requirePermission('customers.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const [updated] = await db
      .update(customers)
      .set({
        name: b.name ? String(b.name).trim() : undefined,
        companyName: b.companyName !== undefined ? String(b.companyName) : undefined,
        phone: b.phone !== undefined ? String(b.phone) : undefined,
        email: b.email !== undefined ? String(b.email) : undefined,
        address: b.address !== undefined ? String(b.address) : undefined,
        city: b.city !== undefined ? String(b.city) : undefined,
        taxId: b.taxId !== undefined ? String(b.taxId) : undefined,
        notes: b.notes !== undefined ? String(b.notes) : undefined,
        updatedAt: new Date(),
      })
      .where(eq(customers.id, id))
      .returning();
    res.json({ customer: updated });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de modifier le client.');
  }
});

router.delete('/customers/:id', requirePermission('customers.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const linked = await db.select().from(sales).where(eq(sales.customerId, id)).limit(1);
    if (linked.length > 0) {
      res.status(400).json({ error: 'Ce client possède des factures et ne peut être supprimé.' });
      return;
    }
    await db.delete(customers).where(eq(customers.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Suppression client impossible.');
  }
});

// ==========================================
// PURCHASES
// ==========================================

function calculateOrderTotals(
  items: Array<{ quantity: number; unitPrice: number; discountPercent?: number }>,
  globalDiscount: number,
  taxRate: number,
) {
  let subtotal = 0;
  const computedItems = items.map((it) => {
    const qty = round2(Number(it.quantity));
    const price = round2(Number(it.unitPrice));
    const discPct = round2(Number(it.discountPercent || 0));
    const lineNet = round2(qty * price * (1 - discPct / 100));
    subtotal = round2(subtotal + lineNet);
    return { ...it, quantity: qty, unitPrice: price, discountPercent: discPct, totalPrice: lineNet };
  });
  const disc = Math.min(subtotal, Math.max(0, round2(globalDiscount)));
  const taxable = round2(subtotal - disc);
  const taxAmount = round2((taxable * taxRate) / 100);
  const totalAmount = round2(taxable + taxAmount);
  return { subtotal, discountAmount: disc, taxRate, taxAmount, totalAmount, computedItems };
}

router.get('/purchases', requirePermission('purchases.view'), async (_req, res) => {
  try {
    const rows = await db.select().from(purchases).orderBy(desc(purchases.purchaseDate), desc(purchases.id));
    const sups = await db.select().from(suppliers);
    const whs = await db.select().from(warehouses);
    const supMap = new Map(sups.map((s) => [s.id, s.companyName]));
    const whMap = new Map(whs.map((w) => [w.id, w.name]));

    res.json({
      purchases: rows.map((p) => ({
        ...p,
        supplierName: supMap.get(p.supplierId) || 'Fournisseur',
        warehouseName: whMap.get(p.warehouseId) || 'Entrepôt',
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des achats.');
  }
});

router.get('/purchases/:id', requirePermission('purchases.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(purchases).where(eq(purchases.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Achat introuvable.' });
      return;
    }
    const items = await db
      .select({
        id: purchaseItems.id,
        productId: purchaseItems.productId,
        productName: products.name,
        sku: products.sku,
        unit: products.unit,
        quantity: purchaseItems.quantity,
        receivedQuantity: purchaseItems.receivedQuantity,
        unitPrice: purchaseItems.unitPrice,
        discountPercent: purchaseItems.discountPercent,
        taxRate: purchaseItems.taxRate,
        totalPrice: purchaseItems.totalPrice,
      })
      .from(purchaseItems)
      .innerJoin(products, eq(purchaseItems.productId, products.id))
      .where(eq(purchaseItems.purchaseId, id));

    const payRows = await db.select().from(payments).where(eq(payments.purchaseId, id));
    const docRows = await db.select().from(documents).where(eq(documents.purchaseId, id));
    const sup = await db.select().from(suppliers).where(eq(suppliers.id, rows[0].supplierId)).limit(1);
    const wh = await db.select().from(warehouses).where(eq(warehouses.id, rows[0].warehouseId)).limit(1);

    res.json({
      purchase: {
        ...rows[0],
        supplier: sup[0] || null,
        warehouse: wh[0] || null,
      },
      items,
      payments: payRows,
      documents: docRows,
    });
  } catch (err) {
    handleRouteError(res, err, "Erreur chargement détail de l'achat.");
  }
});

router.post('/purchases', requirePermission('purchases.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const supplierId = Number(b.supplierId);
    const warehouseId = Number(b.warehouseId);
    const status = String(b.status || 'Brouillon');
    const items = Array.isArray(b.items) ? b.items : [];
    if (!supplierId || !warehouseId || items.length === 0) {
      res.status(400).json({ error: 'Fournisseur, entrepôt et au moins un article requis.' });
      return;
    }

    const totals = calculateOrderTotals(items, Number(b.discountAmount || 0), Number(b.taxRate ?? 20));

    const created = await db.transaction(async (tx) => {
      const countRes = await tx.select({ count: sql<number>`count(*)::int` }).from(purchases);
      const nextNum = (countRes[0]?.count ?? 0) + 1;
      const purchaseNumber =
        b.purchaseNumber && String(b.purchaseNumber).trim()
          ? String(b.purchaseNumber).trim()
          : `ACH-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;

      const [pur] = await tx
        .insert(purchases)
        .values({
          purchaseNumber,
          supplierId,
          warehouseId,
          status,
          purchaseDate: String(b.purchaseDate || new Date().toISOString().slice(0, 10)),
          dueDate: b.dueDate ? String(b.dueDate) : null,
          subtotal: fmt2(totals.subtotal),
          discountAmount: fmt2(totals.discountAmount),
          taxRate: fmt2(totals.taxRate),
          taxAmount: fmt2(totals.taxAmount),
          totalAmount: fmt2(totals.totalAmount),
          paidAmount: '0.00',
          paymentStatus: 'Impayée',
          notes: b.notes ? String(b.notes) : null,
          createdBy: req.profile!.id,
        })
        .returning();

      await tx.insert(purchaseItems).values(
        totals.computedItems.map((it: any) => ({
          purchaseId: pur.id,
          productId: Number(it.productId),
          quantity: fmt2(it.quantity),
          receivedQuantity:
            status === 'Reçu' || status === 'Confirmé'
              ? fmt2(it.quantity)
              : status === 'Partiellement reçu'
                ? fmt2(Number(it.receivedQuantity || 0))
                : '0.00',
          unitPrice: fmt2(it.unitPrice),
          discountPercent: fmt2(it.discountPercent),
          taxRate: fmt2(totals.taxRate),
          totalPrice: fmt2(it.totalPrice),
        })),
      );

      await reconcilePurchaseStock(tx, pur.id, {
        id: req.profile!.id,
        fullName: req.profile!.fullName,
      });

      const initialPayment = round2(Number(b.initialPayment || 0));
      if (initialPayment > 0 && status !== 'Brouillon' && status !== 'Annulé') {
        await tx.insert(payments).values({
          paymentNumber: `PAY-F-${Date.now().toString().slice(-6)}`,
          paymentType: 'FOURNISSEUR',
          purchaseId: pur.id,
          supplierId,
          amount: fmt2(initialPayment),
          paymentMethod: String(b.paymentMethod || 'Virement bancaire'),
          paymentDate: String(b.purchaseDate || new Date().toISOString().slice(0, 10)),
          reference: `REG-${purchaseNumber}`,
          notes: `Règlement initial ${purchaseNumber}`,
          createdBy: req.profile!.id,
        });
        await recomputePurchasePaymentStatus(tx, pur.id);
      }

      await tx.insert(notifications).values({
        type: 'NOUVEL_ACHAT',
        severity: 'info',
        title: `Nouvel achat ${purchaseNumber}`,
        message: `Bon d'achat créé (${status}) pour ${fmt2(totals.totalAmount)} MAD.`,
        entityType: 'purchase',
        entityId: pur.id,
      });

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Création achat ${purchaseNumber} (${status})`,
        module: 'Achats',
        entityType: 'purchase',
        entityId: pur.id,
      });

      return pur;
    });

    res.status(201).json({ purchase: created });
  } catch (err) {
    handleRouteError(res, err, "Erreur lors de la création de l'achat.");
  }
});

router.put('/purchases/:id', requirePermission('purchases.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};

    const updated = await db.transaction(async (tx) => {
      const existingRows = await tx.select().from(purchases).where(eq(purchases.id, id)).limit(1);
      if (existingRows.length === 0) throw new Error('Achat introuvable.');
      const existing = existingRows[0];

      const nextStatus = b.status ? String(b.status) : existing.status;
      const items = Array.isArray(b.items) ? b.items : null;

      if (items && items.length > 0) {
        const totals = calculateOrderTotals(
          items,
          Number(b.discountAmount ?? existing.discountAmount),
          Number(b.taxRate ?? existing.taxRate),
        );

        await tx
          .update(purchases)
          .set({
            supplierId: b.supplierId ? Number(b.supplierId) : existing.supplierId,
            warehouseId: b.warehouseId ? Number(b.warehouseId) : existing.warehouseId,
            status: nextStatus,
            purchaseDate: b.purchaseDate ? String(b.purchaseDate) : existing.purchaseDate,
            dueDate: b.dueDate !== undefined ? (b.dueDate ? String(b.dueDate) : null) : existing.dueDate,
            subtotal: fmt2(totals.subtotal),
            discountAmount: fmt2(totals.discountAmount),
            taxRate: fmt2(totals.taxRate),
            taxAmount: fmt2(totals.taxAmount),
            totalAmount: fmt2(totals.totalAmount),
            notes: b.notes !== undefined ? (b.notes ? String(b.notes) : null) : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(purchases.id, id));

        await tx.delete(purchaseItems).where(eq(purchaseItems.purchaseId, id));
        await tx.insert(purchaseItems).values(
          totals.computedItems.map((it: any) => ({
            purchaseId: id,
            productId: Number(it.productId),
            quantity: fmt2(it.quantity),
            receivedQuantity:
              nextStatus === 'Reçu' || nextStatus === 'Confirmé'
                ? fmt2(it.quantity)
                : nextStatus === 'Partiellement reçu'
                  ? fmt2(Number(it.receivedQuantity ?? it.quantity))
                  : '0.00',
            unitPrice: fmt2(it.unitPrice),
            discountPercent: fmt2(it.discountPercent),
            taxRate: fmt2(totals.taxRate),
            totalPrice: fmt2(it.totalPrice),
          })),
        );
      } else {
        await tx
          .update(purchases)
          .set({
            status: nextStatus,
            notes: b.notes !== undefined ? (b.notes ? String(b.notes) : null) : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(purchases.id, id));

        if (nextStatus === 'Reçu' || nextStatus === 'Confirmé') {
          await tx
            .update(purchaseItems)
            .set({ receivedQuantity: sql`${purchaseItems.quantity}` })
            .where(eq(purchaseItems.purchaseId, id));
        }
      }

      await reconcilePurchaseStock(tx, id, {
        id: req.profile!.id,
        fullName: req.profile!.fullName,
      });
      await recomputePurchasePaymentStatus(tx, id);

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Mise à jour achat ${existing.purchaseNumber} (${nextStatus})`,
        module: 'Achats',
        entityType: 'purchase',
        entityId: id,
      });

      const refreshed = await tx.select().from(purchases).where(eq(purchases.id, id)).limit(1);
      return refreshed[0];
    });

    res.json({ purchase: updated });
  } catch (err) {
    handleRouteError(res, err, "Erreur lors de la mise à jour de l'achat.");
  }
});

// ==========================================
// SALES & INVOICES
// ==========================================

router.get('/sales', requirePermission('sales.view'), async (_req, res) => {
  try {
    const rows = await db.select().from(sales).orderBy(desc(sales.saleDate), desc(sales.id));
    const custs = await db.select().from(customers);
    const whs = await db.select().from(warehouses);
    const custMap = new Map(custs.map((c) => [c.id, c.companyName || c.name]));
    const whMap = new Map(whs.map((w) => [w.id, w.name]));

    res.json({
      sales: rows.map((s) => ({
        ...s,
        customerName: custMap.get(s.customerId) || 'Client',
        warehouseName: whMap.get(s.warehouseId) || 'Entrepôt',
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des ventes.');
  }
});

router.get('/sales/:id', requirePermission('sales.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(sales).where(eq(sales.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Facture introuvable.' });
      return;
    }
    const items = await db
      .select({
        id: saleItems.id,
        productId: saleItems.productId,
        productName: products.name,
        sku: products.sku,
        unit: products.unit,
        quantity: saleItems.quantity,
        unitPrice: saleItems.unitPrice,
        discountPercent: saleItems.discountPercent,
        taxRate: saleItems.taxRate,
        totalPrice: saleItems.totalPrice,
      })
      .from(saleItems)
      .innerJoin(products, eq(saleItems.productId, products.id))
      .where(eq(saleItems.saleId, id));

    const payRows = await db.select().from(payments).where(eq(payments.saleId, id));
    const docRows = await db.select().from(documents).where(eq(documents.saleId, id));
    const cust = await db.select().from(customers).where(eq(customers.id, rows[0].customerId)).limit(1);
    const wh = await db.select().from(warehouses).where(eq(warehouses.id, rows[0].warehouseId)).limit(1);

    res.json({
      sale: {
        ...rows[0],
        customer: cust[0] || null,
        warehouse: wh[0] || null,
      },
      items,
      payments: payRows,
      documents: docRows,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement détail de la vente.');
  }
});

router.post('/sales', requirePermission('sales.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const customerId = Number(b.customerId);
    const warehouseId = Number(b.warehouseId);
    const status = String(b.status || 'Confirmée');
    const items = Array.isArray(b.items) ? b.items : [];
    const allowOversell =
      Boolean(b.allowOversell) &&
      (req.profile!.roleName === 'Administrateur' || req.profile!.permissions.includes('sales.oversell'));

    if (!customerId || !warehouseId || items.length === 0) {
      res.status(400).json({ error: 'Client, entrepôt et au moins un article requis.' });
      return;
    }

    const totals = calculateOrderTotals(items, Number(b.discountAmount || 0), Number(b.taxRate ?? 20));

    const created = await db.transaction(async (tx) => {
      const countRes = await tx.select({ count: sql<number>`count(*)::int` }).from(sales);
      const nextNum = (countRes[0]?.count ?? 0) + 1;
      const invoiceNumber =
        b.invoiceNumber && String(b.invoiceNumber).trim()
          ? String(b.invoiceNumber).trim()
          : `FAC-${new Date().getFullYear()}-${String(nextNum).padStart(4, '0')}`;

      const [sale] = await tx
        .insert(sales)
        .values({
          invoiceNumber,
          customerId,
          warehouseId,
          status,
          saleDate: String(b.saleDate || new Date().toISOString().slice(0, 10)),
          dueDate: b.dueDate ? String(b.dueDate) : null,
          subtotal: fmt2(totals.subtotal),
          discountAmount: fmt2(totals.discountAmount),
          taxRate: fmt2(totals.taxRate),
          taxAmount: fmt2(totals.taxAmount),
          totalAmount: fmt2(totals.totalAmount),
          paidAmount: '0.00',
          notes: b.notes ? String(b.notes) : null,
          createdBy: req.profile!.id,
        })
        .returning();

      await tx.insert(saleItems).values(
        totals.computedItems.map((it: any) => ({
          saleId: sale.id,
          productId: Number(it.productId),
          quantity: fmt2(it.quantity),
          unitPrice: fmt2(it.unitPrice),
          discountPercent: fmt2(it.discountPercent),
          taxRate: fmt2(totals.taxRate),
          totalPrice: fmt2(it.totalPrice),
        })),
      );

      await reconcileSaleStock(
        tx,
        sale.id,
        { id: req.profile!.id, fullName: req.profile!.fullName },
        allowOversell,
      );

      const initialPayment =
        status === 'Payée'
          ? totals.totalAmount
          : round2(Number(b.initialPayment || 0));

      if (initialPayment > 0 && status !== 'Brouillon' && status !== 'Annulée') {
        await tx.insert(payments).values({
          paymentNumber: `PAY-C-${Date.now().toString().slice(-6)}`,
          paymentType: 'CLIENT',
          saleId: sale.id,
          customerId,
          amount: fmt2(initialPayment),
          paymentMethod: String(b.paymentMethod || 'Espèces'),
          paymentDate: String(b.saleDate || new Date().toISOString().slice(0, 10)),
          reference: `ENC-${invoiceNumber}`,
          notes: `Encaissement facture ${invoiceNumber}`,
          createdBy: req.profile!.id,
        });
        await recomputeSalePaymentStatus(tx, sale.id);
      }

      await tx.insert(notifications).values({
        type: 'NOUVELLE_VENTE',
        severity: 'info',
        title: `Nouvelle facture ${invoiceNumber}`,
        message: `Vente enregistrée (${status}) d'un montant de ${fmt2(totals.totalAmount)} MAD.`,
        entityType: 'sale',
        entityId: sale.id,
      });

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Création vente ${invoiceNumber} (${status})`,
        module: 'Ventes',
        entityType: 'sale',
        entityId: sale.id,
      });

      const refreshed = await tx.select().from(sales).where(eq(sales.id, sale.id)).limit(1);
      return refreshed[0];
    });

    res.status(201).json({ sale: created });
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors de la création de la vente.');
  }
});

router.put('/sales/:id', requirePermission('sales.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const allowOversell =
      Boolean(b.allowOversell) &&
      (req.profile!.roleName === 'Administrateur' || req.profile!.permissions.includes('sales.oversell'));

    const updated = await db.transaction(async (tx) => {
      const existingRows = await tx.select().from(sales).where(eq(sales.id, id)).limit(1);
      if (existingRows.length === 0) throw new Error('Vente introuvable.');
      const existing = existingRows[0];

      const nextStatus = b.status ? String(b.status) : existing.status;
      const items = Array.isArray(b.items) ? b.items : null;

      if (items && items.length > 0) {
        const totals = calculateOrderTotals(
          items,
          Number(b.discountAmount ?? existing.discountAmount),
          Number(b.taxRate ?? existing.taxRate),
        );
        await tx
          .update(sales)
          .set({
            customerId: b.customerId ? Number(b.customerId) : existing.customerId,
            warehouseId: b.warehouseId ? Number(b.warehouseId) : existing.warehouseId,
            status: nextStatus,
            saleDate: b.saleDate ? String(b.saleDate) : existing.saleDate,
            dueDate: b.dueDate !== undefined ? (b.dueDate ? String(b.dueDate) : null) : existing.dueDate,
            subtotal: fmt2(totals.subtotal),
            discountAmount: fmt2(totals.discountAmount),
            taxRate: fmt2(totals.taxRate),
            taxAmount: fmt2(totals.taxAmount),
            totalAmount: fmt2(totals.totalAmount),
            notes: b.notes !== undefined ? (b.notes ? String(b.notes) : null) : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(sales.id, id));

        await tx.delete(saleItems).where(eq(saleItems.saleId, id));
        await tx.insert(saleItems).values(
          totals.computedItems.map((it: any) => ({
            saleId: id,
            productId: Number(it.productId),
            quantity: fmt2(it.quantity),
            unitPrice: fmt2(it.unitPrice),
            discountPercent: fmt2(it.discountPercent),
            taxRate: fmt2(totals.taxRate),
            totalPrice: fmt2(it.totalPrice),
          })),
        );
      } else {
        await tx
          .update(sales)
          .set({
            status: nextStatus,
            notes: b.notes !== undefined ? (b.notes ? String(b.notes) : null) : existing.notes,
            updatedAt: new Date(),
          })
          .where(eq(sales.id, id));
      }

      await reconcileSaleStock(
        tx,
        id,
        { id: req.profile!.id, fullName: req.profile!.fullName },
        allowOversell,
      );
      await recomputeSalePaymentStatus(tx, id);

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Mise à jour vente ${existing.invoiceNumber} (${nextStatus})`,
        module: 'Ventes',
        entityType: 'sale',
        entityId: id,
      });

      const refreshed = await tx.select().from(sales).where(eq(sales.id, id)).limit(1);
      return refreshed[0];
    });

    res.json({ sale: updated });
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors de la mise à jour de la vente.');
  }
});

// ==========================================
// PAYMENTS, EXPENSES & FINANCES
// ==========================================

router.get('/payments', requirePermission('finance.view'), async (_req, res) => {
  try {
    const rows = await db.select().from(payments).orderBy(desc(payments.paymentDate), desc(payments.id));
    const custs = await db.select().from(customers);
    const sups = await db.select().from(suppliers);
    const allSales = await db.select().from(sales);
    const allPurchases = await db.select().from(purchases);

    const custMap = new Map(custs.map((c) => [c.id, c.companyName || c.name]));
    const supMap = new Map(sups.map((s) => [s.id, s.companyName]));
    const saleMap = new Map(allSales.map((s) => [s.id, s.invoiceNumber]));
    const purMap = new Map(allPurchases.map((p) => [p.id, p.purchaseNumber]));

    res.json({
      payments: rows.map((p) => ({
        ...p,
        partyName: p.customerId
          ? custMap.get(p.customerId) || 'Client'
          : p.supplierId
            ? supMap.get(p.supplierId) || 'Fournisseur'
            : '—',
        documentNumber: p.saleId
          ? saleMap.get(p.saleId) || ''
          : p.purchaseId
            ? purMap.get(p.purchaseId) || ''
            : '',
      })),
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des paiements.');
  }
});

router.post('/payments', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const paymentType = String(b.paymentType || 'CLIENT'); // 'CLIENT' | 'FOURNISSEUR'
    const amount = round2(Number(b.amount));
    const paymentMethod = String(b.paymentMethod || 'Espèces');
    const paymentDate = String(b.paymentDate || new Date().toISOString().slice(0, 10));
    const saleId = b.saleId ? Number(b.saleId) : null;
    const purchaseId = b.purchaseId ? Number(b.purchaseId) : null;

    if (amount <= 0) {
      res.status(400).json({ error: 'Le montant du paiement doit être supérieur à 0.' });
      return;
    }

    const created = await db.transaction(async (tx) => {
      let customerId = b.customerId ? Number(b.customerId) : null;
      let supplierId = b.supplierId ? Number(b.supplierId) : null;

      if (saleId) {
        const sRows = await tx.select().from(sales).where(eq(sales.id, saleId)).limit(1);
        if (sRows.length === 0) throw new Error('Facture associée introuvable.');
        customerId = sRows[0].customerId;
      }
      if (purchaseId) {
        const pRows = await tx.select().from(purchases).where(eq(purchases.id, purchaseId)).limit(1);
        if (pRows.length === 0) throw new Error('Achat associé introuvable.');
        supplierId = pRows[0].supplierId;
      }

      const paymentNumber = `PAY-${paymentType === 'CLIENT' ? 'C' : 'F'}-${Date.now().toString().slice(-6)}`;
      const [pay] = await tx
        .insert(payments)
        .values({
          paymentNumber,
          paymentType,
          saleId,
          purchaseId,
          customerId,
          supplierId,
          amount: fmt2(amount),
          paymentMethod,
          paymentDate,
          reference: b.reference ? String(b.reference) : null,
          notes: b.notes ? String(b.notes) : null,
          createdBy: req.profile!.id,
        })
        .returning();

      if (saleId) await recomputeSalePaymentStatus(tx, saleId);
      if (purchaseId) await recomputePurchasePaymentStatus(tx, purchaseId);

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Enregistrement paiement ${paymentNumber} (${fmt2(amount)} MAD)`,
        module: 'Finances',
        entityType: 'payment',
        entityId: pay.id,
      });

      return pay;
    });

    res.status(201).json({ payment: created });
  } catch (err) {
    handleRouteError(res, err, "Erreur lors de l'enregistrement du paiement.");
  }
});

router.get('/expenses', requirePermission('finance.view'), async (_req, res) => {
  try {
    const rows = await db.select().from(expenses).orderBy(desc(expenses.expenseDate), desc(expenses.id));
    res.json({ expenses: rows });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des dépenses.');
  }
});

router.post('/expenses', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const title = String(b.title || '').trim();
    const category = String(b.category || 'Autre');
    const amount = round2(Number(b.amount));
    if (!title || amount <= 0) {
      res.status(400).json({ error: 'Libellé et montant positif requis.' });
      return;
    }

    const [created] = await db
      .insert(expenses)
      .values({
        title,
        category,
        amount: fmt2(amount),
        expenseDate: String(b.expenseDate || new Date().toISOString().slice(0, 10)),
        paymentMethod: String(b.paymentMethod || 'Espèces'),
        description: b.description ? String(b.description) : null,
        receiptUrl: b.receiptUrl ? String(b.receiptUrl) : null,
        createdBy: req.profile!.id,
      })
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Dépense ajoutée : ${title} (${fmt2(amount)} MAD)`,
      module: 'Finances',
      entityType: 'expense',
      entityId: created.id,
    });
    res.status(201).json({ expense: created });
  } catch (err) {
    handleRouteError(res, err, 'Erreur création dépense.');
  }
});

router.delete('/expenses/:id', requirePermission('finance.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    await db.delete(expenses).where(eq(expenses.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Suppression dépense impossible.');
  }
});

router.get('/finance/summary', requirePermission('finance.view'), async (req, res) => {
  try {
    const startDate = req.query.startDate ? String(req.query.startDate) : '';
    const endDate = req.query.endDate ? String(req.query.endDate) : '';

    const allSales = await db.select().from(sales);
    const allPurchases = await db.select().from(purchases);
    const allPayments = await db.select().from(payments);
    const allExpenses = await db.select().from(expenses);

    const inRange = (d: string) => {
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    const activeSales = allSales.filter(
      (s) => s.status !== 'Brouillon' && s.status !== 'Annulée' && inRange(s.saleDate),
    );
    const activePurchases = allPurchases.filter(
      (p) => p.status !== 'Brouillon' && p.status !== 'Annulé' && inRange(p.purchaseDate),
    );
    const rangedPayments = allPayments.filter((p) => inRange(p.paymentDate));
    const rangedExpenses = allExpenses.filter((e) => inRange(e.expenseDate));

    const totalSalesRevenue = activeSales.reduce((a, s) => a + Number(s.totalAmount), 0);
    const totalSalesSubtotal = activeSales.reduce((a, s) => a + Number(s.subtotal) - Number(s.discountAmount), 0);
    const totalPurchasesCost = activePurchases.reduce((a, p) => a + Number(p.totalAmount), 0);
    const totalOperatingExpenses = rangedExpenses.reduce((a, e) => a + Number(e.amount), 0);

    // Compute exact COGS from sold items
    const soldRows = await db
      .select({
        saleDate: sales.saleDate,
        saleStatus: sales.status,
        quantity: saleItems.quantity,
        purchasePrice: products.purchasePrice,
      })
      .from(saleItems)
      .innerJoin(sales, eq(saleItems.saleId, sales.id))
      .innerJoin(products, eq(saleItems.productId, products.id));

    const cogs = soldRows
      .filter((r) => r.saleStatus !== 'Brouillon' && r.saleStatus !== 'Annulée' && inRange(r.saleDate))
      .reduce((a, r) => a + Number(r.quantity) * Number(r.purchasePrice), 0);

    const grossProfit = totalSalesSubtotal - cogs;
    const netProfit = grossProfit - totalOperatingExpenses;

    const cashIn = rangedPayments
      .filter((p) => p.paymentType === 'CLIENT' && p.paymentMethod === 'Espèces')
      .reduce((a, p) => a + Number(p.amount), 0);
    const bankIn = rangedPayments
      .filter((p) => p.paymentType === 'CLIENT' && p.paymentMethod !== 'Espèces')
      .reduce((a, p) => a + Number(p.amount), 0);
    const cashOut =
      rangedPayments
        .filter((p) => p.paymentType === 'FOURNISSEUR' && p.paymentMethod === 'Espèces')
        .reduce((a, p) => a + Number(p.amount), 0) +
      rangedExpenses
        .filter((e) => e.paymentMethod === 'Espèces')
        .reduce((a, e) => a + Number(e.amount), 0);
    const bankOut =
      rangedPayments
        .filter((p) => p.paymentType === 'FOURNISSEUR' && p.paymentMethod !== 'Espèces')
        .reduce((a, p) => a + Number(p.amount), 0) +
      rangedExpenses
        .filter((e) => e.paymentMethod !== 'Espèces')
        .reduce((a, e) => a + Number(e.amount), 0);

    const customerDebts = activeSales.reduce(
      (a, s) => a + Math.max(0, Number(s.totalAmount) - Number(s.paidAmount)),
      0,
    );
    const supplierDebts = activePurchases.reduce(
      (a, p) => a + Math.max(0, Number(p.totalAmount) - Number(p.paidAmount)),
      0,
    );

    const todayStr = new Date().toISOString().slice(0, 10);
    const monthStr = todayStr.slice(0, 7);

    const dailyRevenue = activeSales
      .filter((s) => s.saleDate === todayStr)
      .reduce((a, s) => a + Number(s.totalAmount), 0);
    const dailyCashCollected = rangedPayments
      .filter((p) => p.paymentDate === todayStr && p.paymentType === 'CLIENT')
      .reduce((a, p) => a + Number(p.amount), 0);
    const dailyExpenses = rangedExpenses
      .filter((e) => e.expenseDate === todayStr)
      .reduce((a, e) => a + Number(e.amount), 0);

    const monthlyRevenue = activeSales
      .filter((s) => s.saleDate.startsWith(monthStr))
      .reduce((a, s) => a + Number(s.totalAmount), 0);
    const monthlyPurchases = activePurchases
      .filter((p) => p.purchaseDate.startsWith(monthStr))
      .reduce((a, p) => a + Number(p.totalAmount), 0);
    const monthlyExpenses = rangedExpenses
      .filter((e) => e.expenseDate.startsWith(monthStr))
      .reduce((a, e) => a + Number(e.amount), 0);

    res.json({
      summary: {
        totalSalesRevenue: round2(totalSalesRevenue),
        totalPurchasesCost: round2(totalPurchasesCost),
        totalOperatingExpenses: round2(totalOperatingExpenses),
        cogs: round2(cogs),
        grossProfit: round2(grossProfit),
        netProfit: round2(netProfit),
        cashBalance: round2(cashIn - cashOut),
        bankBalance: round2(bankIn - bankOut),
        cashIn: round2(cashIn),
        cashOut: round2(cashOut),
        bankIn: round2(bankIn),
        bankOut: round2(bankOut),
        customerDebts: round2(customerDebts),
        supplierDebts: round2(supplierDebts),
        daily: {
          revenue: round2(dailyRevenue),
          collected: round2(dailyCashCollected),
          expenses: round2(dailyExpenses),
        },
        monthly: {
          revenue: round2(monthlyRevenue),
          purchases: round2(monthlyPurchases),
          expenses: round2(monthlyExpenses),
        },
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur calcul bilan financier.');
  }
});

// ==========================================
// DOCUMENTS & SCANNER IA (GEMINI VISION)
// ==========================================

router.get('/documents', requirePermission('documents.view'), async (req, res) => {
  try {
    const search = String(req.query.search || '').toLowerCase().trim();
    const docType = String(req.query.type || 'all');
    const dateFilter = String(req.query.date || '');

    const rows = await db.select().from(documents).orderBy(desc(documents.createdAt));
    const sups = await db.select().from(suppliers);
    const custs = await db.select().from(customers);
    const supMap = new Map(sups.map((s) => [s.id, s.companyName]));
    const custMap = new Map(custs.map((c) => [c.id, c.companyName || c.name]));

    const filtered = rows
      .filter((d) => {
        if (docType !== 'all' && d.documentType !== docType) return false;
        if (dateFilter && d.documentDate !== dateFilter) return false;
        if (search) {
          return (
            d.title.toLowerCase().includes(search) ||
            (d.referenceNumber || '').toLowerCase().includes(search) ||
            d.fileName.toLowerCase().includes(search)
          );
        }
        return true;
      })
      .map((d) => ({
        ...d,
        supplierName: d.supplierId ? supMap.get(d.supplierId) || null : null,
        customerName: d.customerId ? custMap.get(d.customerId) || null : null,
      }));

    res.json({ documents: filtered });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement des documents.');
  }
});

router.post(
  '/documents/upload',
  requirePermission('documents.scan'),
  docUpload.single('file'),
  async (req: AuthRequest, res) => {
    try {
      if (!req.file) {
        res.status(400).json({ error: 'Veuillez sélectionner ou photographier un document (JPG, PNG, PDF).' });
        return;
      }
      const b = req.body || {};
      const [created] = await db
        .insert(documents)
        .values({
          title: b.title ? String(b.title).trim() : req.file.originalname,
          documentType: b.documentType ? String(b.documentType) : 'Facture',
          referenceNumber: b.referenceNumber ? String(b.referenceNumber) : null,
          documentDate: b.documentDate ? String(b.documentDate) : new Date().toISOString().slice(0, 10),
          fileName: req.file.originalname,
          storedFileName: req.file.filename,
          mimeType: req.file.mimetype,
          fileSize: req.file.size,
          fileUrl: `/api/documents/0/file`,
          purchaseId: b.purchaseId ? Number(b.purchaseId) : null,
          saleId: b.saleId ? Number(b.saleId) : null,
          supplierId: b.supplierId ? Number(b.supplierId) : null,
          customerId: b.customerId ? Number(b.customerId) : null,
          ocrStatus: 'Non analysé',
          uploadedBy: req.profile!.id,
        })
        .returning();

      const finalUrl = `/api/documents/${created.id}/file`;
      const [updated] = await db
        .update(documents)
        .set({ fileUrl: finalUrl })
        .where(eq(documents.id, created.id))
        .returning();

      await logActivity(db, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Téléversement document "${updated.title}" (sans impact stock/finance)`,
        module: 'Documents IA',
        entityType: 'document',
        entityId: updated.id,
      });

      res.status(201).json({ document: updated });
    } catch (err) {
      handleRouteError(res, err, 'Erreur lors du téléversement du document.');
    }
  },
);

router.get('/documents/:id/file', requirePermission('documents.view'), async (req, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    const doc = rows[0];
    const filePath = safeConfinedPath(DOC_UPLOAD_DIR, doc.storedFileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Fichier physique introuvable.' });
      return;
    }
    res.setHeader('Content-Type', doc.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (doc.mimeType === 'image/svg+xml') {
      res.setHeader('Content-Security-Policy', 'sandbox');
    }
    if (req.query.download === '1') {
      res.setHeader('Content-Disposition', `attachment; filename="${encodeURIComponent(doc.fileName)}"`);
    } else {
      res.setHeader('Content-Disposition', `inline; filename="${encodeURIComponent(doc.fileName)}"`);
    }
    res.sendFile(filePath);
  } catch (err) {
    handleRouteError(res, err, 'Erreur lecture du document.');
  }
});

// Run Gemini Vision OCR on an uploaded document (NEVER modifies stock or financials!)
router.post('/documents/:id/ocr', requirePermission('documents.scan'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    const doc = rows[0];
    const filePath = safeConfinedPath(DOC_UPLOAD_DIR, doc.storedFileName);
    if (!filePath || !fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Fichier source introuvable sur le serveur.' });
      return;
    }

    const supportedMime = new Set(['image/jpeg', 'image/jpg', 'image/png', 'application/pdf']);
    let mimeTypeToSend = doc.mimeType;
    let bufferToSend = fs.readFileSync(filePath);

    if (doc.mimeType === 'image/svg+xml') {
      // Allow testing OCR even on sample SVG documents by sending text/plain or converting context
      res.status(400).json({
        error: "Veuillez téléverser une photo (JPG/PNG) ou un PDF pour l'analyse OCR Gemini Vision.",
      });
      return;
    }
    if (!supportedMime.has(mimeTypeToSend)) {
      mimeTypeToSend = 'image/jpeg';
    }

    const extracted = await analyzeDocumentWithGemini(bufferToSend, mimeTypeToSend);

    // Match extracted items against existing products by SKU, barcode, or fuzzy name
    const allProducts = await db.select().from(products);
    const allSuppliers = await db.select().from(suppliers);
    const allCustomers = await db.select().from(customers);

    const matchedItems = extracted.items.map((item) => {
      const refLower = (item.reference || '').toLowerCase().trim();
      const nameLower = (item.productName || '').toLowerCase().trim();
      const matched = allProducts.find(
        (p) =>
          (refLower && (p.sku.toLowerCase() === refLower || (p.barcode && p.barcode.toLowerCase() === refLower))) ||
          (nameLower && (p.name.toLowerCase().includes(nameLower) || nameLower.includes(p.name.toLowerCase()))),
      );
      return {
        ...item,
        matchedProductId: matched?.id ?? null,
        matchedProductName: matched ? `${matched.sku} — ${matched.name}` : null,
        createNewProduct: !matched,
      };
    });

    const matchedSupplier = allSuppliers.find(
      (s) =>
        extracted.supplierName &&
        s.companyName.toLowerCase().includes(extracted.supplierName.toLowerCase().trim()),
    );
    const matchedCustomer = allCustomers.find(
      (c) =>
        extracted.customerName &&
        (c.companyName || c.name).toLowerCase().includes(extracted.customerName.toLowerCase().trim()),
    );

    const payload = {
      ...extracted,
      items: matchedItems,
      matchedSupplierId: matchedSupplier?.id ?? null,
      matchedCustomerId: matchedCustomer?.id ?? null,
    };

    await db
      .update(documents)
      .set({
        ocrStatus: 'Analysé',
        ocrRawData: payload,
      })
      .where(eq(documents.id, id));

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Analyse OCR Gemini Vision du document #${id}`,
      module: 'Documents IA',
      entityType: 'document',
      entityId: id,
    });

    res.json({ extraction: payload });
  } catch (err) {
    handleRouteError(res, err, "Échec de l'analyse OCR Gemini Vision.");
  }
});

// Validate extracted OCR form -> ONLY THEN create business document + link original file
router.post('/documents/:id/validate', requirePermission('documents.scan'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const targetAction = String(b.targetAction || 'purchase'); // 'purchase' | 'sale' | 'attach_only'
    const warehouseId = Number(b.warehouseId);
    const items = Array.isArray(b.items) ? b.items : [];

    const result = await db.transaction(async (tx) => {
      const docRows = await tx.select().from(documents).where(eq(documents.id, id)).limit(1);
      if (docRows.length === 0) throw new Error('Document introuvable.');
      const doc = docRows[0];

      // Create any new products requested during validation
      const resolvedItems: Array<{ productId: number; quantity: number; unitPrice: number }> = [];
      for (const it of items) {
        let productId = it.matchedProductId ? Number(it.matchedProductId) : null;
        if (!productId && it.createNewProduct) {
          const sku =
            it.reference && String(it.reference).trim()
              ? String(it.reference).trim().toUpperCase()
              : `SCAN-${Date.now().toString().slice(-5)}-${Math.floor(Math.random() * 90 + 10)}`;
          const [newProd] = await tx
            .insert(products)
            .values({
              name: String(it.productName || 'Article scanné').trim(),
              sku,
              purchasePrice: fmt2(Number(it.unitPrice || 0)),
              wholesalePrice: fmt2(Number(it.unitPrice || 0) * 1.18),
              retailPrice: fmt2(Number(it.unitPrice || 0) * 1.3),
              minSellingPrice: fmt2(Number(it.unitPrice || 0) * 1.1),
              currentQuantity: '0.00',
              minStockThreshold: '10.00',
              unit: 'Pièce',
              supplierId: b.supplierId ? Number(b.supplierId) : null,
            })
            .returning();
          productId = newProd.id;
        }
        if (productId && Number(it.quantity) > 0) {
          resolvedItems.push({
            productId,
            quantity: round2(Number(it.quantity)),
            unitPrice: round2(Number(it.unitPrice || 0)),
          });
        }
      }

      let createdPurchaseId: number | null = null;
      let createdSaleId: number | null = null;
      let supplierId: number | null = b.supplierId ? Number(b.supplierId) : null;
      let customerId: number | null = b.customerId ? Number(b.customerId) : null;

      if (targetAction === 'purchase') {
        if (!supplierId && b.supplierName) {
          const [newSup] = await tx
            .insert(suppliers)
            .values({ companyName: String(b.supplierName).trim() })
            .returning();
          supplierId = newSup.id;
        }
        if (!supplierId || !warehouseId || resolvedItems.length === 0) {
          throw new Error('Fournisseur, entrepôt et au moins un produit valide requis.');
        }

        const totals = calculateOrderTotals(
          resolvedItems,
          Number(b.discountAmount || 0),
          Number(b.taxRate ?? 20),
        );
        const countRes = await tx.select({ count: sql<number>`count(*)::int` }).from(purchases);
        const purNum =
          b.invoiceNumber && String(b.invoiceNumber).trim()
            ? `${String(b.invoiceNumber).trim()}-${(countRes[0]?.count ?? 0) + 1}`
            : `ACH-${new Date().getFullYear()}-${String((countRes[0]?.count ?? 0) + 1).padStart(4, '0')}`;

        const purchaseStatus = String(b.purchaseStatus || 'Confirmé');
        const [pur] = await tx
          .insert(purchases)
          .values({
            purchaseNumber: purNum,
            supplierId,
            warehouseId,
            status: purchaseStatus,
            purchaseDate: String(b.documentDate || new Date().toISOString().slice(0, 10)),
            subtotal: fmt2(totals.subtotal),
            discountAmount: fmt2(totals.discountAmount),
            taxRate: fmt2(totals.taxRate),
            taxAmount: fmt2(totals.taxAmount),
            totalAmount: fmt2(totals.totalAmount),
            notes: `Généré depuis Scanner IA (${doc.fileName})`,
            createdBy: req.profile!.id,
          })
          .returning();

        await tx.insert(purchaseItems).values(
          totals.computedItems.map((it: any) => ({
            purchaseId: pur.id,
            productId: it.productId,
            quantity: fmt2(it.quantity),
            receivedQuantity: purchaseStatus === 'Confirmé' || purchaseStatus === 'Reçu' ? fmt2(it.quantity) : '0.00',
            unitPrice: fmt2(it.unitPrice),
            discountPercent: '0.00',
            taxRate: fmt2(totals.taxRate),
            totalPrice: fmt2(it.totalPrice),
          })),
        );

        await reconcilePurchaseStock(tx, pur.id, {
          id: req.profile!.id,
          fullName: req.profile!.fullName,
        });
        createdPurchaseId = pur.id;
      } else if (targetAction === 'sale') {
        if (!customerId && b.customerName) {
          const [newCust] = await tx
            .insert(customers)
            .values({ name: String(b.customerName).trim(), companyName: String(b.customerName).trim() })
            .returning();
          customerId = newCust.id;
        }
        if (!customerId || !warehouseId || resolvedItems.length === 0) {
          throw new Error('Client, entrepôt et au moins un produit valide requis.');
        }

        const totals = calculateOrderTotals(
          resolvedItems,
          Number(b.discountAmount || 0),
          Number(b.taxRate ?? 20),
        );
        const countRes = await tx.select({ count: sql<number>`count(*)::int` }).from(sales);
        const invNum =
          b.invoiceNumber && String(b.invoiceNumber).trim()
            ? `${String(b.invoiceNumber).trim()}-${(countRes[0]?.count ?? 0) + 1}`
            : `FAC-${new Date().getFullYear()}-${String((countRes[0]?.count ?? 0) + 1).padStart(4, '0')}`;

        const saleStatus = String(b.saleStatus || 'Confirmée');
        const [sale] = await tx
          .insert(sales)
          .values({
            invoiceNumber: invNum,
            customerId,
            warehouseId,
            status: saleStatus,
            saleDate: String(b.documentDate || new Date().toISOString().slice(0, 10)),
            subtotal: fmt2(totals.subtotal),
            discountAmount: fmt2(totals.discountAmount),
            taxRate: fmt2(totals.taxRate),
            taxAmount: fmt2(totals.taxAmount),
            totalAmount: fmt2(totals.totalAmount),
            notes: `Généré depuis Scanner IA (${doc.fileName})`,
            createdBy: req.profile!.id,
          })
          .returning();

        await tx.insert(saleItems).values(
          totals.computedItems.map((it: any) => ({
            saleId: sale.id,
            productId: it.productId,
            quantity: fmt2(it.quantity),
            unitPrice: fmt2(it.unitPrice),
            discountPercent: '0.00',
            taxRate: fmt2(totals.taxRate),
            totalPrice: fmt2(it.totalPrice),
          })),
        );

        await reconcileSaleStock(
          tx,
          sale.id,
          { id: req.profile!.id, fullName: req.profile!.fullName },
          false,
        );
        createdSaleId = sale.id;
      }

      const [updatedDoc] = await tx
        .update(documents)
        .set({
          documentType: String(b.documentType || doc.documentType),
          referenceNumber: b.invoiceNumber ? String(b.invoiceNumber) : doc.referenceNumber,
          documentDate: b.documentDate ? String(b.documentDate) : doc.documentDate,
          purchaseId: createdPurchaseId ?? (b.purchaseId ? Number(b.purchaseId) : doc.purchaseId),
          saleId: createdSaleId ?? (b.saleId ? Number(b.saleId) : doc.saleId),
          supplierId: supplierId ?? doc.supplierId,
          customerId: customerId ?? doc.customerId,
          ocrStatus: 'Validé',
          ocrRawData: b,
        })
        .where(eq(documents.id, id))
        .returning();

      await logActivity(tx, {
        userId: req.profile!.id,
        userName: req.profile!.fullName,
        action: `Validation document IA #${id} (${targetAction})`,
        module: 'Documents IA',
        entityType: 'document',
        entityId: id,
      });

      return { document: updatedDoc, purchaseId: createdPurchaseId, saleId: createdSaleId };
    });

    res.json(result);
  } catch (err) {
    handleRouteError(res, err, 'Erreur lors de la validation du document.');
  }
});

router.delete('/documents/:id', requirePermission('documents.delete'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const rows = await db.select().from(documents).where(eq(documents.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Document introuvable.' });
      return;
    }
    const doc = rows[0];
    const filePath = safeConfinedPath(DOC_UPLOAD_DIR, doc.storedFileName);
    if (filePath && fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
    await db.delete(documents).where(eq(documents.id, id));
    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Suppression document "${doc.title}"`,
      module: 'Documents IA',
      entityType: 'document',
      entityId: id,
    });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Erreur suppression document.');
  }
});

// ==========================================
// REPORTS & NOTIFICATIONS
// ==========================================

router.get('/reports', requirePermission('reports.export'), async (req, res) => {
  try {
    const reportType = String(req.query.type || 'inventory');
    const startDate = req.query.startDate ? String(req.query.startDate) : '';
    const endDate = req.query.endDate ? String(req.query.endDate) : '';
    const categoryId = req.query.categoryId ? Number(req.query.categoryId) : null;
    const productId = req.query.productId ? Number(req.query.productId) : null;
    const customerId = req.query.customerId ? Number(req.query.customerId) : null;
    const supplierId = req.query.supplierId ? Number(req.query.supplierId) : null;
    const warehouseId = req.query.warehouseId ? Number(req.query.warehouseId) : null;

    const inRange = (d: string) => {
      if (startDate && d < startDate) return false;
      if (endDate && d > endDate) return false;
      return true;
    };

    const allCats = await db.select().from(categories);
    const allProds = await db.select().from(products);
    const allCusts = await db.select().from(customers);
    const allSups = await db.select().from(suppliers);
    const allWhs = await db.select().from(warehouses);

    const catMap = new Map(allCats.map((c) => [c.id, c.name]));
    const custMap = new Map(allCusts.map((c) => [c.id, c.companyName || c.name]));
    const supMap = new Map(allSups.map((s) => [s.id, s.companyName]));
    const whMap = new Map(allWhs.map((w) => [w.id, w.name]));

    let rows: Array<Record<string, unknown>> = [];

    if (reportType === 'inventory' || reportType === 'valuation' || reportType === 'low_stock') {
      const wsRows = await db.select().from(warehouseStock);
      rows = allProds
        .filter((p) => {
          if (categoryId && p.categoryId !== categoryId) return false;
          if (productId && p.id !== productId) return false;
          if (supplierId && p.supplierId !== supplierId) return false;
          if (reportType === 'low_stock') {
            return Number(p.currentQuantity) <= Number(p.minStockThreshold);
          }
          return true;
        })
        .map((p) => {
          const qty = warehouseId
            ? Number(wsRows.find((w) => w.warehouseId === warehouseId && w.productId === p.id)?.quantity ?? 0)
            : Number(p.currentQuantity);
          const purchaseVal = round2(qty * Number(p.purchasePrice));
          const wholesaleVal = round2(qty * Number(p.wholesalePrice));
          return {
            sku: p.sku,
            produit: p.name,
            categorie: p.categoryId ? catMap.get(p.categoryId) || '—' : '—',
            unite: p.unit,
            quantite: qty,
            seuilMin: Number(p.minStockThreshold),
            prixAchat: Number(p.purchasePrice),
            prixGros: Number(p.wholesalePrice),
            valeurStock: purchaseVal,
            valeurVente: wholesaleVal,
          };
        });
    } else if (reportType === 'sales') {
      const allSales = await db.select().from(sales).orderBy(desc(sales.saleDate));
      rows = allSales
        .filter((s) => {
          if (!inRange(s.saleDate)) return false;
          if (customerId && s.customerId !== customerId) return false;
          if (warehouseId && s.warehouseId !== warehouseId) return false;
          return true;
        })
        .map((s) => ({
          numero: s.invoiceNumber,
          date: s.saleDate,
          client: custMap.get(s.customerId) || 'Client',
          entrepot: whMap.get(s.warehouseId) || 'Entrepôt',
          statut: s.status,
          totalTTC: Number(s.totalAmount),
          paye: Number(s.paidAmount),
          reste: round2(Math.max(0, Number(s.totalAmount) - Number(s.paidAmount))),
        }));
    } else if (reportType === 'purchases') {
      const allPurchases = await db.select().from(purchases).orderBy(desc(purchases.purchaseDate));
      rows = allPurchases
        .filter((p) => {
          if (!inRange(p.purchaseDate)) return false;
          if (supplierId && p.supplierId !== supplierId) return false;
          if (warehouseId && p.warehouseId !== warehouseId) return false;
          return true;
        })
        .map((p) => ({
          numero: p.purchaseNumber,
          date: p.purchaseDate,
          fournisseur: supMap.get(p.supplierId) || 'Fournisseur',
          entrepot: whMap.get(p.warehouseId) || 'Entrepôt',
          statut: p.status,
          totalTTC: Number(p.totalAmount),
          paye: Number(p.paidAmount),
          reste: round2(Math.max(0, Number(p.totalAmount) - Number(p.paidAmount))),
        }));
    } else if (reportType === 'profit') {
      const soldItems = await db
        .select({
          invoiceNumber: sales.invoiceNumber,
          saleDate: sales.saleDate,
          status: sales.status,
          customerId: sales.customerId,
          warehouseId: sales.warehouseId,
          productId: saleItems.productId,
          productName: products.name,
          categoryId: products.categoryId,
          quantity: saleItems.quantity,
          totalPrice: saleItems.totalPrice,
          purchasePrice: products.purchasePrice,
        })
        .from(saleItems)
        .innerJoin(sales, eq(saleItems.saleId, sales.id))
        .innerJoin(products, eq(saleItems.productId, products.id));

      rows = soldItems
        .filter((r) => {
          if (r.status === 'Brouillon' || r.status === 'Annulée') return false;
          if (!inRange(r.saleDate)) return false;
          if (customerId && r.customerId !== customerId) return false;
          if (warehouseId && r.warehouseId !== warehouseId) return false;
          if (productId && r.productId !== productId) return false;
          if (categoryId && r.categoryId !== categoryId) return false;
          return true;
        })
        .map((r) => {
          const rev = Number(r.totalPrice);
          const cost = round2(Number(r.quantity) * Number(r.purchasePrice));
          const margin = round2(rev - cost);
          return {
            facture: r.invoiceNumber,
            date: r.saleDate,
            produit: r.productName,
            quantite: Number(r.quantity),
            caHT: rev,
            coutAchat: cost,
            margeBrute: margin,
          };
        });
    } else if (reportType === 'customer_debts') {
      const allSales = await db.select().from(sales);
      rows = allCusts
        .filter((c) => !customerId || c.id === customerId)
        .map((c) => {
          const cSales = allSales.filter(
            (s) => s.customerId === c.id && s.status !== 'Brouillon' && s.status !== 'Annulée' && inRange(s.saleDate),
          );
          const total = cSales.reduce((a, s) => a + Number(s.totalAmount), 0);
          const paid = cSales.reduce((a, s) => a + Number(s.paidAmount), 0);
          return {
            client: c.companyName || c.name,
            ville: c.city || '—',
            telephone: c.phone || '—',
            totalFacture: round2(total),
            totalPaye: round2(paid),
            soldeDu: round2(Math.max(0, total - paid)),
          };
        })
        .filter((r) => r.soldeDu > 0);
    } else if (reportType === 'supplier_debts') {
      const allPurchases = await db.select().from(purchases);
      rows = allSups
        .filter((s) => !supplierId || s.id === supplierId)
        .map((s) => {
          const sPurs = allPurchases.filter(
            (p) => p.supplierId === s.id && p.status !== 'Brouillon' && p.status !== 'Annulé' && inRange(p.purchaseDate),
          );
          const total = sPurs.reduce((a, p) => a + Number(p.totalAmount), 0);
          const paid = sPurs.reduce((a, p) => a + Number(p.paidAmount), 0);
          return {
            fournisseur: s.companyName,
            ville: s.city || '—',
            telephone: s.phone || '—',
            totalAchats: round2(total),
            totalRegle: round2(paid),
            detteRestante: round2(Math.max(0, total - paid)),
          };
        })
        .filter((r) => r.detteRestante > 0);
    } else if (reportType === 'movements') {
      const movs = await db
        .select({
          date: stockMovements.createdAt,
          productId: stockMovements.productId,
          produit: products.name,
          sku: products.sku,
          warehouseId: stockMovements.warehouseId,
          entrepot: warehouses.name,
          type: stockMovements.movementType,
          quantite: stockMovements.quantity,
          avant: stockMovements.previousQuantity,
          apres: stockMovements.newQuantity,
          reference: stockMovements.referenceNumber,
          utilisateur: stockMovements.userName,
        })
        .from(stockMovements)
        .innerJoin(products, eq(stockMovements.productId, products.id))
        .innerJoin(warehouses, eq(stockMovements.warehouseId, warehouses.id))
        .orderBy(desc(stockMovements.createdAt))
        .limit(300);

      rows = movs
        .filter((m) => {
          const d = m.date.toISOString().slice(0, 10);
          if (!inRange(d)) return false;
          if (productId && m.productId !== productId) return false;
          if (warehouseId && m.warehouseId !== warehouseId) return false;
          return true;
        })
        .map((m) => ({
          date: m.date.toISOString().slice(0, 10),
          sku: m.sku,
          produit: m.produit,
          entrepot: m.entrepot,
          type: m.type,
          variation: Number(m.quantite),
          nouveauStock: Number(m.apres),
          reference: m.reference || '—',
          utilisateur: m.utilisateur || '—',
        }));
    } else if (reportType === 'expenses') {
      const exps = await db.select().from(expenses).orderBy(desc(expenses.expenseDate));
      rows = exps
        .filter((e) => inRange(e.expenseDate))
        .map((e) => ({
          date: e.expenseDate,
          libelle: e.title,
          categorie: e.category,
          modePaiement: e.paymentMethod,
          montant: Number(e.amount),
        }));
    } else if (reportType === 'financial') {
      const allSales = await db.select().from(sales);
      const allPurchases = await db.select().from(purchases);
      const allExpenses = await db.select().from(expenses);
      const ca = allSales
        .filter((s) => s.status !== 'Brouillon' && s.status !== 'Annulée' && inRange(s.saleDate))
        .reduce((a, s) => a + Number(s.totalAmount), 0);
      const ach = allPurchases
        .filter((p) => p.status !== 'Brouillon' && p.status !== 'Annulé' && inRange(p.purchaseDate))
        .reduce((a, p) => a + Number(p.totalAmount), 0);
      const dep = allExpenses
        .filter((e) => inRange(e.expenseDate))
        .reduce((a, e) => a + Number(e.amount), 0);
      rows = [
        { indicateur: "Chiffre d'affaires TTC", montantMAD: round2(ca) },
        { indicateur: 'Total Achats TTC', montantMAD: round2(ach) },
        { indicateur: 'Charges & Dépenses opérationnelles', montantMAD: round2(dep) },
        { indicateur: 'Solde brut (CA - Achats - Dépenses)', montantMAD: round2(ca - ach - dep) },
      ];
    }

    res.json({ rows });
  } catch (err) {
    handleRouteError(res, err, 'Erreur génération du rapport.');
  }
});

router.get('/notifications', async (_req, res) => {
  try {
    const rows = await db
      .select()
      .from(notifications)
      .orderBy(notifications.isRead, desc(notifications.createdAt))
      .limit(50);
    res.json({ notifications: rows });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement notifications.');
  }
});

router.post('/notifications/:id/read', async (req, res) => {
  try {
    const id = Number(req.params.id);
    await db.update(notifications).set({ isRead: true }).where(eq(notifications.id, id));
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Erreur notification.');
  }
});

router.post('/notifications/read-all', async (_req, res) => {
  try {
    await db.update(notifications).set({ isRead: true });
    res.json({ ok: true });
  } catch (err) {
    handleRouteError(res, err, 'Erreur notifications.');
  }
});

// ==========================================
// ADMIN: USERS, ROLES, PERMISSIONS & AUDIT LOGS
// ==========================================

router.get('/admin/users', requirePermission('users.manage'), async (_req, res) => {
  try {
    const allUsers = await db.select().from(profiles).orderBy(profiles.id);
    const allRoles = await db.select().from(roles).orderBy(roles.id);
    const allPerms = await db.select().from(permissions).orderBy(permissions.module, permissions.id);

    res.json({
      users: allUsers.map((u) => ({
        id: u.id,
        uid: u.uid,
        email: u.email,
        fullName: u.fullName,
        phone: u.phone,
        roleId: u.roleId,
        roleName: u.roleName,
        customPermissions: u.customPermissions,
        isActive: u.isActive,
        hasPassword: Boolean(u.passwordHash),
        lastLoginAt: u.lastLoginAt,
        createdAt: u.createdAt,
      })),
      roles: allRoles,
      permissions: allPerms,
    });
  } catch (err) {
    handleRouteError(res, err, 'Erreur chargement utilisateurs.');
  }
});

router.post('/admin/users', requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const b = req.body || {};
    const email = String(b.email || '').toLowerCase().trim();
    const fullName = String(b.fullName || '').trim();
    const roleName = String(b.roleName || 'Employé');
    const password = b.password ? String(b.password) : '';

    if (!email || !fullName) {
      res.status(400).json({ error: 'Email et nom complet requis.' });
      return;
    }
    if (password && password.length < 8) {
      res.status(400).json({ error: 'Le mot de passe doit contenir au moins 8 caractères.' });
      return;
    }

    const dup = await db.select().from(profiles).where(eq(profiles.email, email)).limit(1);
    if (dup.length > 0) {
      res.status(409).json({ error: 'Un utilisateur avec cet email existe déjà.' });
      return;
    }

    const roleRows = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);
    const role = roleRows[0];

    const [created] = await db
      .insert(profiles)
      .values({
        uid: `staff_${crypto.randomBytes(10).toString('hex')}`,
        email,
        fullName,
        phone: b.phone ? String(b.phone) : null,
        roleId: role?.id ?? null,
        roleName: role?.name ?? roleName,
        customPermissions: Array.isArray(b.customPermissions) ? b.customPermissions : [],
        isActive: b.isActive !== false,
        passwordHash: password ? hashPassword(password) : null,
      })
      .returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Création utilisateur ${email} (${roleName})`,
      module: 'Administration',
      entityType: 'profile',
      entityId: created.id,
    });

    res.status(201).json({
      user: {
        id: created.id,
        uid: created.uid,
        email: created.email,
        fullName: created.fullName,
        phone: created.phone,
        roleId: created.roleId,
        roleName: created.roleName,
        customPermissions: created.customPermissions,
        isActive: created.isActive,
        hasPassword: Boolean(created.passwordHash),
        lastLoginAt: created.lastLoginAt,
        createdAt: created.createdAt,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de créer le compte utilisateur.');
  }
});

router.put('/admin/users/:id', requirePermission('users.manage'), async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    const b = req.body || {};
    const rows = await db.select().from(profiles).where(eq(profiles.id, id)).limit(1);
    if (rows.length === 0) {
      res.status(404).json({ error: 'Utilisateur introuvable.' });
      return;
    }

    if (id === req.profile!.id && b.isActive === false) {
      res.status(400).json({ error: 'Vous ne pouvez pas désactiver votre propre compte administrateur.' });
      return;
    }

    const roleName = b.roleName ? String(b.roleName) : rows[0].roleName;
    const roleRows = await db.select().from(roles).where(eq(roles.name, roleName)).limit(1);

    const updateSet: Record<string, unknown> = {
      fullName: b.fullName ? String(b.fullName).trim() : rows[0].fullName,
      phone: b.phone !== undefined ? (b.phone ? String(b.phone) : null) : rows[0].phone,
      roleId: roleRows[0]?.id ?? rows[0].roleId,
      roleName,
      customPermissions: Array.isArray(b.customPermissions) ? b.customPermissions : rows[0].customPermissions,
      isActive: b.isActive !== undefined ? Boolean(b.isActive) : rows[0].isActive,
      updatedAt: new Date(),
    };

    if (b.newPassword && String(b.newPassword).length >= 8) {
      updateSet['passwordHash'] = hashPassword(String(b.newPassword));
    }

    const [updated] = await db.update(profiles).set(updateSet).where(eq(profiles.id, id)).returning();

    await logActivity(db, {
      userId: req.profile!.id,
      userName: req.profile!.fullName,
      action: `Modification compte ${updated.email} (${updated.roleName}, actif=${updated.isActive})`,
      module: 'Administration',
      entityType: 'profile',
      entityId: id,
    });

    res.json({
      user: {
        id: updated.id,
        uid: updated.uid,
        email: updated.email,
        fullName: updated.fullName,
        phone: updated.phone,
        roleId: updated.roleId,
        roleName: updated.roleName,
        customPermissions: updated.customPermissions,
        isActive: updated.isActive,
        hasPassword: Boolean(updated.passwordHash),
        lastLoginAt: updated.lastLoginAt,
        createdAt: updated.createdAt,
      },
    });
  } catch (err) {
    handleRouteError(res, err, 'Impossible de modifier le compte utilisateur.');
  }
});

router.get('/admin/logs', requirePermission('users.manage'), async (req, res) => {
  try {
    const moduleFilter = String(req.query.module || 'all');
    const rows = await db.select().from(activityLogs).orderBy(desc(activityLogs.createdAt)).limit(250);
    const filtered =
      moduleFilter === 'all' ? rows : rows.filter((r) => r.module === moduleFilter);
    res.json({ logs: filtered });
  } catch (err) {
    handleRouteError(res, err, "Erreur chargement du journal d'activité.");
  }
});

router.use((_req, res) => {
  res.status(404).json({ error: 'Point de terminaison API introuvable.' });
});

export default router;

