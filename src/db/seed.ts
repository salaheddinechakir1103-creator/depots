import fs from 'fs';
import os from 'os';
import path from 'path';
import { sql } from 'drizzle-orm';
import { db } from './index.ts';
import {
  categories,
  customers,
  documents,
  expenses,
  notifications,
  payments,
  products,
  purchaseItems,
  purchases,
  saleItems,
  sales,
  stockMovements,
  suppliers,
  warehouseStock,
  warehouses,
} from './schema.ts';
import { ensureRbacDefaults } from '../middleware/auth.ts';
import { fmt2 } from '../services/stockEngine.ts';

const UPLOAD_DIR = process.env['VERCEL']
  ? path.resolve(os.tmpdir(), 'stockpro_uploads', 'documents')
  : path.resolve(process.cwd(), 'uploads', 'documents');

let seedPromise: Promise<void> | null = null;

function createSampleSvgDocument(title: string, subtitle: string, lines: string[], total: string): string {
  const lineEls = lines
    .map(
      (line, idx) =>
        `<text x="48" y="${210 + idx * 32}" font-family="monospace" font-size="14" fill="#1e293b">${line}</text>`,
    )
    .join('\n');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="540" viewBox="0 0 800 540">
  <rect width="800" height="540" fill="#ffffff"/>
  <rect x="24" y="24" width="752" height="492" rx="8" fill="#f8fafc" stroke="#cbd5e1" stroke-width="2"/>
  <text x="48" y="76" font-family="sans-serif" font-size="24" font-weight="bold" fill="#0f172a">${title}</text>
  <text x="48" y="106" font-family="sans-serif" font-size="14" fill="#475569">${subtitle}</text>
  <line x1="48" y1="130" x2="752" y2="130" stroke="#cbd5e1" stroke-width="1"/>
  <text x="48" y="168" font-family="sans-serif" font-size="13" font-weight="bold" fill="#0f766e">DÉTAIL DES ARTICLES</text>
  ${lineEls}
  <line x1="48" y1="420" x2="752" y2="420" stroke="#cbd5e1" stroke-width="1"/>
  <text x="48" y="468" font-family="sans-serif" font-size="20" font-weight="bold" fill="#0f172a">${total}</text>
</svg>`;
}

export async function ensureSeeded(profileId?: number | null): Promise<void> {
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    await ensureRbacDefaults();

    const countRes = await db.select({ count: sql<number>`count(*)::int` }).from(categories);
    if ((countRes[0]?.count ?? 0) > 0) {
      return;
    }

    await db.transaction(async (tx) => {
      const checkAgain = await tx.select({ count: sql<number>`count(*)::int` }).from(categories);
      if ((checkAgain[0]?.count ?? 0) > 0) return;

      // 1. 5 Categories
      const insertedCategories = await tx
        .insert(categories)
        .values([
          { name: 'Boissons & Eaux', description: 'Eaux minérales, jus, sodas, thés et cafés en gros', color: '#0F766E' },
          { name: 'Épicerie & Huiles', description: 'Huiles alimentaires, farines, sucres, conserves et céréales', color: '#B45309' },
          { name: 'Produits Laitiers & Frais', description: 'Lait UHT, fromages, beurres et yaourts longue conservation', color: '#1D4ED8' },
          { name: 'Hygiène & Entretien', description: 'Détergents, savons, désinfectants et papier hygiénique', color: '#4338CA' },
          { name: 'Emballage & Fournitures', description: 'Cartons, sacs kraft, films étirables et gobelets pro', color: '#475569' },
        ])
        .returning();

      const catId = (idx: number) => insertedCategories[idx].id;

      // 2. 5 Suppliers
      const insertedSuppliers = await tx
        .insert(suppliers)
        .values([
          {
            companyName: 'Atlas Distribution SARL',
            contactPerson: 'Karim Benali',
            phone: '+212 522 45 88 10',
            email: 'commandes@atlas-distrib.ma',
            address: 'Zone Industrielle Sidi Bernoussi, Lot 42',
            city: 'Casablanca',
            taxId: 'ICE-001584920000041',
            notes: 'Fournisseur principal boissons et eaux minérales. Délai règlement 30 jours.',
          },
          {
            companyName: 'Société Huileries du Souss',
            contactPerson: 'Nadia El Fassi',
            phone: '+212 528 33 19 40',
            email: 'ventes@huileries-souss.ma',
            address: 'Quartier Industriel Tassila, Rue 12',
            city: 'Agadir',
            taxId: 'ICE-002198340000089',
            notes: 'Huiles végétales, huile d’olive vierge et conditionnement bidons 5L.',
          },
          {
            companyName: 'Centrale Laitière Maghrébine',
            contactPerson: 'Youssef Chraibi',
            phone: '+212 523 31 74 00',
            email: 'pro@clm-maroc.ma',
            address: 'Route Côtière KM 18',
            city: 'Mohammedia',
            taxId: 'ICE-000845210000017',
            notes: 'Livraison réfrigérée 2 fois par semaine (lundi et jeudi).',
          },
          {
            companyName: 'Groupe Hygiène Maroc',
            contactPerson: 'Salma Tazi',
            phone: '+212 539 94 22 65',
            email: 'b2b@hygienemaroc.ma',
            address: 'Zone Franche Logistique, Module 8',
            city: 'Tanger',
            taxId: 'ICE-001927360000053',
            notes: 'Gamme complète lessives, javel et papier ouate.',
          },
          {
            companyName: 'PackPro Emballages',
            contactPerson: 'Omar Berrada',
            phone: '+212 537 36 90 12',
            email: 'devis@packpro.ma',
            address: 'Zone Industrielle Bir Rami',
            city: 'Kénitra',
            taxId: 'ICE-002641090000028',
            notes: 'Cartons ondulés, palettes films et emballages alimentaires.',
          },
        ])
        .returning();

      const supId = (idx: number) => insertedSuppliers[idx].id;

      // 3. 10 Customers
      const insertedCustomers = await tx
        .insert(customers)
        .values([
          { name: 'Hassan Alaoui', companyName: 'Supermarché Al Baraka', phone: '+212 661 23 45 67', email: 'achat@albaraka.ma', address: 'Bd Mohammed V, N° 118', city: 'Casablanca', taxId: 'ICE-003112233000011', notes: 'Client fidèle, volume mensuel élevé.' },
          { name: 'Meryem Kadiri', companyName: 'Hôtel Royal Horizon', phone: '+212 661 88 99 10', email: 'economat@royalhorizon.ma', address: 'Corniche Ain Diab', city: 'Casablanca', taxId: 'ICE-003445566000022', notes: 'Livraison tôt le matin exigée.' },
          { name: 'Rachid Bennani', companyName: 'Épicerie Centrale Rabat', phone: '+212 662 14 78 52', email: 'contact@epiceriecentrale.ma', address: 'Av. Allal Ben Abdellah, 45', city: 'Rabat', taxId: 'ICE-003778899000033', notes: 'Paiement par chèque à 15 jours.' },
          { name: 'Souad Zemmouri', companyName: 'Restaurant La Sqala Pro', phone: '+212 663 55 12 09', email: 'appro@lasqala.ma', address: 'Bd des Almohades', city: 'Casablanca', taxId: 'ICE-003990011000044', notes: 'Commandes hebdomadaires huiles et boissons.' },
          { name: 'Driss Mansouri', companyName: 'Grossiste Marrakech Nord', phone: '+212 664 30 41 52', email: 'driss@marrakech-gros.ma', address: 'Quartier Industriel Sidi Ghanem', city: 'Marrakech', taxId: 'ICE-004123456000055', notes: 'Retrait directement au dépôt Marrakech.' },
          { name: 'Leila Benjelloun', companyName: 'Café & Pâtisserie Atlas', phone: '+212 665 71 82 93', email: 'atlas.patisserie@gmail.com', address: 'Rue de la Liberté, 22', city: 'Marrakech', taxId: 'ICE-004234567000066', notes: 'Achats fréquents de lait, beurre et sucre.' },
          { name: 'Abdellah Fassi', companyName: 'Supérette Oasis Fès', phone: '+212 666 49 38 27', email: 'oasis.fes@yahoo.fr', address: 'Av. Hassan II, Résidence Nador', city: 'Fès', taxId: 'ICE-004345678000077', notes: 'Transport via messagerie.' },
          { name: 'Kenza Slaoui', companyName: 'Marché Dar Bouazza', phone: '+212 667 90 12 34', email: 'achats@marchedarbouazza.ma', address: 'Route d’Azemmour KM 14', city: 'Dar Bouazza', taxId: 'ICE-004456789000088', notes: 'Bon payeur au comptant.' },
          { name: 'Tarik Ouali', companyName: 'Complexe Les Oliviers', phone: '+212 668 11 22 33', email: 'gestion@lesoliviers.ma', address: 'Route de l’Ourika KM 6', city: 'Marrakech', taxId: 'ICE-004567890000099', notes: 'Facturation fin de mois.' },
          { name: 'Samira Guessous', companyName: 'Centrale d’Achat Orientale', phone: '+212 669 77 66 55', email: 'commandes@cao-oujda.ma', address: 'Zone Industrielle Oujda', city: 'Oujda', taxId: 'ICE-004678901000010', notes: 'Commandes par palettes complètes.' },
        ])
        .returning();

      const custId = (idx: number) => insertedCustomers[idx].id;

      // 4. 2 Warehouses
      const insertedWarehouses = await tx
        .insert(warehouses)
        .values([
          {
            name: 'Entrepôt Principal Casablanca',
            code: 'CASA-01',
            address: 'Zone Industrielle Ain Sebaâ, Allée des Bouleaux',
            city: 'Casablanca',
            managerName: 'Amine Rahmani',
            phone: '+212 522 67 12 30',
            isDefault: true,
            isActive: true,
          },
          {
            name: 'Dépôt Régional Marrakech',
            code: 'MAR-01',
            address: 'Zone Industrielle Sidi Ghanem, Lot 114',
            city: 'Marrakech',
            managerName: 'Houda Benkirane',
            phone: '+212 524 33 45 90',
            isDefault: false,
            isActive: true,
          },
        ])
        .returning();

      const whCasa = insertedWarehouses[0].id;
      const whMarrakech = insertedWarehouses[1].id;

      // 5. 30 Products (with warehouse distribution)
      const productSeedDefs = [
        // Boissons & Eaux (0)
        { name: 'Eau Minérale Sidi Ali 1.5L (Pack 6)', sku: 'BOI-001', barcode: '6111000000018', cat: 0, sup: 0, brand: 'Sidi Ali', unit: 'Pack', buy: 21.5, wh: 26.0, ret: 30.0, minP: 24.5, th: 40, casa: 180, mar: 95 },
        { name: 'Eau Gazeuse Oulmès 1L (Pack 6)', sku: 'BOI-002', barcode: '6111000000025', cat: 0, sup: 0, brand: 'Oulmès', unit: 'Pack', buy: 28.0, wh: 34.0, ret: 39.0, minP: 31.5, th: 25, casa: 90, mar: 45 },
        { name: 'Jus d’Orange Valencia 1L (Carton 12)', sku: 'BOI-003', barcode: '6111000000032', cat: 0, sup: 0, brand: 'Valencia', unit: 'Carton', buy: 98.0, wh: 118.0, ret: 132.0, minP: 110.0, th: 20, casa: 65, mar: 30 },
        { name: 'Soda Cola Classique 33cl (Pack 24)', sku: 'BOI-004', barcode: '6111000000049', cat: 0, sup: 0, brand: 'Maghreb Cola', unit: 'Pack', buy: 76.0, wh: 92.0, ret: 108.0, minP: 86.0, th: 30, casa: 110, mar: 55 },
        { name: 'Thé Vert Sultan Chunmee 200g (Carton 24)', sku: 'BOI-005', barcode: '6111000000056', cat: 0, sup: 0, brand: 'Sultan', unit: 'Carton', buy: 240.0, wh: 285.0, ret: 312.0, minP: 268.0, th: 15, casa: 42, mar: 18 },
        { name: 'Café Moulu Asta Espresso 250g (Carton 20)', sku: 'BOI-006', barcode: '6111000000063', cat: 0, sup: 0, brand: 'Asta', unit: 'Carton', buy: 310.0, wh: 365.0, ret: 400.0, minP: 345.0, th: 12, casa: 8, mar: 2 }, // Low stock!

        // Épicerie & Huiles (1)
        { name: 'Huile de Table Lesieur 5L (Carton 4)', sku: 'EPI-007', barcode: '6111000000070', cat: 1, sup: 1, brand: 'Lesieur', unit: 'Carton', buy: 268.0, wh: 312.0, ret: 340.0, minP: 295.0, th: 25, casa: 74, mar: 38 },
        { name: 'Huile d’Olive Vierge Extra Souss 1L (Carton 12)', sku: 'EPI-008', barcode: '6111000000087', cat: 1, sup: 1, brand: 'Oued Souss', unit: 'Carton', buy: 690.0, wh: 790.0, ret: 864.0, minP: 750.0, th: 15, casa: 24, mar: 14 },
        { name: 'Farine Fleur de Blé Tendre 25Kg', sku: 'EPI-009', barcode: '6111000000094', cat: 1, sup: 1, brand: 'Mimoza', unit: 'Sac', buy: 98.0, wh: 116.0, ret: 128.0, minP: 110.0, th: 30, casa: 140, mar: 70 },
        { name: 'Sucre En Morceaux Cosumar 1Kg (Fardeau 10)', sku: 'EPI-010', barcode: '6111000000100', cat: 1, sup: 1, brand: 'Cosumar', unit: 'Fardeau', buy: 64.0, wh: 75.0, ret: 85.0, minP: 71.0, th: 35, casa: 120, mar: 60 },
        { name: 'Riz Basmati Premium 5Kg (Sac)', sku: 'EPI-011', barcode: '6111000000117', cat: 1, sup: 1, brand: 'Cigala', unit: 'Sac', buy: 78.0, wh: 94.0, ret: 108.0, minP: 88.0, th: 20, casa: 52, mar: 22 },
        { name: 'Double Concentré de Tomate 800g (Carton 12)', sku: 'EPI-012', barcode: '6111000000124', cat: 1, sup: 1, brand: 'Aïcha', unit: 'Carton', buy: 165.0, wh: 196.0, ret: 218.0, minP: 185.0, th: 20, casa: 11, mar: 4 }, // Low stock!
        { name: 'Pâtes Alimentaires Penne 500g (Carton 20)', sku: 'EPI-013', barcode: '6111000000131', cat: 1, sup: 1, brand: 'Dari', unit: 'Carton', buy: 118.0, wh: 142.0, ret: 160.0, minP: 134.0, th: 15, casa: 48, mar: 25 },
        { name: 'Couscous Moyen Dari 1Kg (Fardeau 10)', sku: 'EPI-014', barcode: '6111000000148', cat: 1, sup: 1, brand: 'Dari', unit: 'Fardeau', buy: 102.0, wh: 124.0, ret: 140.0, minP: 116.0, th: 15, casa: 0, mar: 0 }, // Out of stock!

        // Produits Laitiers & Frais (2)
        { name: 'Lait UHT Entier Jaouda 1L (Carton 12)', sku: 'LAI-015', barcode: '6111000000155', cat: 2, sup: 2, brand: 'Jaouda', unit: 'Carton', buy: 96.0, wh: 112.0, ret: 124.0, minP: 106.0, th: 35, casa: 130, mar: 65 },
        { name: 'Beurre Doux Importé 250g (Carton 20)', sku: 'LAI-016', barcode: '6111000000162', cat: 2, sup: 2, brand: 'Président', unit: 'Carton', buy: 420.0, wh: 485.0, ret: 530.0, minP: 460.0, th: 10, casa: 26, mar: 12 },
        { name: 'Fromage Fondu 24 Portions (Carton 24)', sku: 'LAI-017', barcode: '6111000000179', cat: 2, sup: 2, brand: 'La Vache Qui Rit', unit: 'Carton', buy: 390.0, wh: 455.0, ret: 495.0, minP: 430.0, th: 12, casa: 34, mar: 16 },
        { name: 'Fromage Edam Boule Rouge 1.8Kg', sku: 'LAI-018', barcode: '6111000000186', cat: 2, sup: 2, brand: 'Kroon', unit: 'Pièce', buy: 145.0, wh: 175.0, ret: 195.0, minP: 165.0, th: 15, casa: 40, mar: 18 },
        { name: 'Crème Fraîche Cuisine UHT 1L (Carton 12)', sku: 'LAI-019', barcode: '6111000000193', cat: 2, sup: 2, brand: 'Chergui', unit: 'Carton', buy: 330.0, wh: 385.0, ret: 420.0, minP: 365.0, th: 10, casa: 5, mar: 3 }, // Low stock!

        // Hygiène & Entretien (3)
        { name: 'Lessive Poudre Automatique 3Kg (Sac)', sku: 'HYG-020', barcode: '6111000000209', cat: 3, sup: 3, brand: 'Ariel Pro', unit: 'Sac', buy: 62.0, wh: 78.0, ret: 89.0, minP: 72.0, th: 25, casa: 85, mar: 42 },
        { name: 'Eau de Javel Concentrée 5L (Carton 4)', sku: 'HYG-021', barcode: '6111000000216', cat: 3, sup: 3, brand: 'Ace', unit: 'Carton', buy: 72.0, wh: 89.0, ret: 102.0, minP: 82.0, th: 20, casa: 62, mar: 34 },
        { name: 'Liquide Vaisselle Citron 1L (Carton 12)', sku: 'HYG-022', barcode: '6111000000223', cat: 3, sup: 3, brand: 'Oni', unit: 'Carton', buy: 120.0, wh: 148.0, ret: 168.0, minP: 138.0, th: 18, casa: 44, mar: 22 },
        { name: 'Papier Hygiénique 12 Rouleaux (Fardeau 6)', sku: 'HYG-023', barcode: '6111000000230', cat: 3, sup: 3, brand: 'Sany', unit: 'Fardeau', buy: 145.0, wh: 175.0, ret: 198.0, minP: 165.0, th: 15, casa: 38, mar: 20 },
        { name: 'Savon Liquide Mains 5L (Bidon)', sku: 'HYG-024', barcode: '6111000000247', cat: 3, sup: 3, brand: 'CleanPro', unit: 'Bidon', buy: 48.0, wh: 62.0, ret: 75.0, minP: 56.0, th: 15, casa: 0, mar: 0 }, // Out of stock!
        { name: 'Nettoyant Sol Pin des Landes 5L (Bidon)', sku: 'HYG-025', barcode: '6111000000254', cat: 3, sup: 3, brand: 'Sanicross', unit: 'Bidon', buy: 39.0, wh: 52.0, ret: 62.0, minP: 47.0, th: 20, casa: 58, mar: 26 },

        // Emballage & Fournitures (4)
        { name: 'Cartons Expédition Double Cannelure 60x40x40 (Lot 25)', sku: 'EMB-026', barcode: '6111000000261', cat: 4, sup: 4, brand: 'PackPro', unit: 'Lot', buy: 195.0, wh: 240.0, ret: 270.0, minP: 225.0, th: 15, casa: 45, mar: 20 },
        { name: 'Film Étirable Palette Transparent 50cm (Carton 6)', sku: 'EMB-027', barcode: '6111000000278', cat: 4, sup: 4, brand: 'PackPro', unit: 'Carton', buy: 225.0, wh: 275.0, ret: 310.0, minP: 255.0, th: 10, casa: 32, mar: 15 },
        { name: 'Sacs Kraft Alimentaires Poignées (Carton 250)', sku: 'EMB-028', barcode: '6111000000285', cat: 4, sup: 4, brand: 'EcoKraft', unit: 'Carton', buy: 180.0, wh: 220.0, ret: 250.0, minP: 205.0, th: 12, casa: 28, mar: 14 },
        { name: 'Gobelets Carton Boissons Chaudes 20cl (Carton 1000)', sku: 'EMB-029', barcode: '6111000000292', cat: 4, sup: 4, brand: 'CupMaroc', unit: 'Carton', buy: 210.0, wh: 255.0, ret: 290.0, minP: 238.0, th: 10, casa: 19, mar: 11 },
        { name: 'Ruban Adhésif Havane 48mm x 66m (Carton 36)', sku: 'EMB-030', barcode: '6111000000308', cat: 4, sup: 4, brand: 'FixTape', unit: 'Carton', buy: 155.0, wh: 190.0, ret: 215.0, minP: 178.0, th: 15, casa: 36, mar: 18 },
      ];

      const insertedProducts = await tx
        .insert(products)
        .values(
          productSeedDefs.map((p) => ({
            name: p.name,
            sku: p.sku,
            barcode: p.barcode,
            categoryId: catId(p.cat),
            supplierId: supId(p.sup),
            brand: p.brand,
            description: `${p.name} — Référence grossiste ${p.brand} conditionnée en ${p.unit}.`,
            purchasePrice: fmt2(p.buy),
            wholesalePrice: fmt2(p.wh),
            retailPrice: fmt2(p.ret),
            minSellingPrice: fmt2(p.minP),
            currentQuantity: fmt2(p.casa + p.mar),
            minStockThreshold: fmt2(p.th),
            unit: p.unit,
            isActive: true,
          })),
        )
        .returning();

      // Warehouse Stock + initial stock movements
      const whStockRows: Array<{ warehouseId: number; productId: number; quantity: string }> = [];
      const movRows: Array<{
        productId: number;
        warehouseId: number;
        quantity: string;
        previousQuantity: string;
        newQuantity: string;
        movementType: string;
        referenceType: string;
        referenceNumber: string;
        userId: number | null;
        userName: string;
        notes: string;
      }> = [];

      insertedProducts.forEach((prod, i) => {
        const def = productSeedDefs[i];
        whStockRows.push(
          { warehouseId: whCasa, productId: prod.id, quantity: fmt2(def.casa) },
          { warehouseId: whMarrakech, productId: prod.id, quantity: fmt2(def.mar) },
        );
        if (def.casa > 0) {
          movRows.push({
            productId: prod.id,
            warehouseId: whCasa,
            quantity: fmt2(def.casa),
            previousQuantity: '0.00',
            newQuantity: fmt2(def.casa),
            movementType: 'ENTREE',
            referenceType: 'manual',
            referenceNumber: 'INV-INIT-2026',
            userId: profileId ?? null,
            userName: 'Direction Exploitation',
            notes: 'Stock initial Entrepôt Principal Casablanca',
          });
        }
        if (def.mar > 0) {
          movRows.push({
            productId: prod.id,
            warehouseId: whMarrakech,
            quantity: fmt2(def.mar),
            previousQuantity: '0.00',
            newQuantity: fmt2(def.mar),
            movementType: 'ENTREE',
            referenceType: 'manual',
            referenceNumber: 'INV-INIT-2026',
            userId: profileId ?? null,
            userName: 'Direction Exploitation',
            notes: 'Stock initial Dépôt Régional Marrakech',
          });
        }
      });

      await tx.insert(warehouseStock).values(whStockRows);
      await tx.insert(stockMovements).values(movRows);

      // 6. Demo Purchases (across months for charts + unpaid supplier balance)
      const purchaseDefs = [
        { num: 'ACH-2026-0001', sup: 0, wh: whCasa, status: 'Reçu', date: '2026-09-12', due: '2026-10-12', payStatus: 'Payée', paidPct: 1, items: [{ idx: 0, qty: 80 }, { idx: 1, qty: 40 }, { idx: 3, qty: 50 }] },
        { num: 'ACH-2026-0002', sup: 1, wh: whCasa, status: 'Reçu', date: '2026-10-08', due: '2026-11-08', payStatus: 'Payée', paidPct: 1, items: [{ idx: 6, qty: 40 }, { idx: 7, qty: 15 }, { idx: 8, qty: 60 }] },
        { num: 'ACH-2026-0003', sup: 2, wh: whMarrakech, status: 'Reçu', date: '2026-11-15', due: '2026-12-15', payStatus: 'Partiellement payée', paidPct: 0.6, items: [{ idx: 14, qty: 50 }, { idx: 15, qty: 15 }, { idx: 16, qty: 20 }] },
        { num: 'ACH-2026-0004', sup: 3, wh: whCasa, status: 'Confirmé', date: '2026-12-03', due: '2027-01-03', payStatus: 'Impayée', paidPct: 0, items: [{ idx: 19, qty: 45 }, { idx: 20, qty: 30 }, { idx: 22, qty: 25 }] },
        { num: 'ACH-2026-0005', sup: 4, wh: whCasa, status: 'En attente', date: '2026-12-16', due: '2027-01-16', payStatus: 'Impayée', paidPct: 0, items: [{ idx: 25, qty: 20 }, { idx: 26, qty: 15 }] },
      ];

      const createdPurchases: Array<{ id: number; purchaseNumber: string; supplierId: number; totalAmount: number; paidAmount: number; date: string }> = [];

      for (const pDef of purchaseDefs) {
        let subtotal = 0;
        const lineRows = pDef.items.map((it) => {
          const prod = insertedProducts[it.idx];
          const unitPrice = Number(prod.purchasePrice);
          const lineTotal = Math.round(unitPrice * it.qty * 100) / 100;
          subtotal += lineTotal;
          return {
            productId: prod.id,
            quantity: fmt2(it.qty),
            receivedQuantity: pDef.status === 'Reçu' || pDef.status === 'Confirmé' ? fmt2(it.qty) : '0.00',
            unitPrice: fmt2(unitPrice),
            discountPercent: '0.00',
            taxRate: '20.00',
            totalPrice: fmt2(lineTotal),
          };
        });
        const taxAmount = Math.round(subtotal * 0.2 * 100) / 100;
        const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
        const paidAmount = Math.round(totalAmount * pDef.paidPct * 100) / 100;

        const [pur] = await tx
          .insert(purchases)
          .values({
            purchaseNumber: pDef.num,
            supplierId: supId(pDef.sup),
            warehouseId: pDef.wh,
            status: pDef.status,
            stockApplied: pDef.status === 'Reçu' || pDef.status === 'Confirmé',
            purchaseDate: pDef.date,
            dueDate: pDef.due,
            subtotal: fmt2(subtotal),
            discountAmount: '0.00',
            taxRate: '20.00',
            taxAmount: fmt2(taxAmount),
            totalAmount: fmt2(totalAmount),
            paidAmount: fmt2(paidAmount),
            paymentStatus: pDef.payStatus,
            notes: `Approvisionnement fournisseur ${pDef.num}`,
            createdBy: profileId ?? null,
          })
          .returning();

        await tx.insert(purchaseItems).values(lineRows.map((l) => ({ ...l, purchaseId: pur.id })));

        if (paidAmount > 0) {
          await tx.insert(payments).values({
            paymentNumber: `PAY-F-${pDef.num.slice(-4)}`,
            paymentType: 'FOURNISSEUR',
            purchaseId: pur.id,
            supplierId: supId(pDef.sup),
            amount: fmt2(paidAmount),
            paymentMethod: 'Virement bancaire',
            paymentDate: pDef.date,
            reference: `VIR-${pDef.num}`,
            notes: `Règlement fournisseur sur ${pDef.num}`,
            createdBy: profileId ?? null,
          });
        }

        createdPurchases.push({
          id: pur.id,
          purchaseNumber: pur.purchaseNumber,
          supplierId: supId(pDef.sup),
          totalAmount,
          paidAmount,
          date: pDef.date,
        });
      }

      // 7. Demo Sales (across months + today's sales + unpaid/partial invoices)
      const todayStr = new Date().toISOString().slice(0, 10);
      const saleDefs = [
        { num: 'FAC-2026-0001', cust: 0, wh: whCasa, status: 'Payée', date: '2026-08-19', due: '2026-09-19', paidPct: 1, items: [{ idx: 0, qty: 40 }, { idx: 6, qty: 20 }, { idx: 14, qty: 35 }] },
        { num: 'FAC-2026-0002', cust: 1, wh: whCasa, status: 'Payée', date: '2026-09-22', due: '2026-10-22', paidPct: 1, items: [{ idx: 2, qty: 25 }, { idx: 7, qty: 12 }, { idx: 15, qty: 10 }] },
        { num: 'FAC-2026-0003', cust: 4, wh: whMarrakech, status: 'Payée', date: '2026-10-14', due: '2026-11-14', paidPct: 1, items: [{ idx: 0, qty: 50 }, { idx: 9, qty: 35 }, { idx: 19, qty: 25 }] },
        { num: 'FAC-2026-0004', cust: 2, wh: whCasa, status: 'Partiellement payée', date: '2026-11-18', due: '2026-12-18', paidPct: 0.5, items: [{ idx: 4, qty: 15 }, { idx: 6, qty: 24 }, { idx: 16, qty: 14 }] },
        { num: 'FAC-2026-0005', cust: 5, wh: whMarrakech, status: 'Impayée', date: '2026-12-05', due: '2026-12-20', paidPct: 0, items: [{ idx: 14, qty: 30 }, { idx: 15, qty: 8 }, { idx: 9, qty: 20 }] },
        { num: 'FAC-2026-0006', cust: 0, wh: whCasa, status: 'Payée', date: todayStr, due: todayStr, paidPct: 1, items: [{ idx: 0, qty: 30 }, { idx: 3, qty: 25 }, { idx: 20, qty: 15 }] },
        { num: 'FAC-2026-0007', cust: 3, wh: whCasa, status: 'Partiellement payée', date: todayStr, due: '2027-01-15', paidPct: 0.4, items: [{ idx: 7, qty: 10 }, { idx: 17, qty: 12 }, { idx: 27, qty: 8 }] },
      ];

      const createdSales: Array<{ id: number; invoiceNumber: string; customerId: number }> = [];

      for (const sDef of saleDefs) {
        let subtotal = 0;
        const lineRows = sDef.items.map((it) => {
          const prod = insertedProducts[it.idx];
          const unitPrice = Number(prod.wholesalePrice);
          const lineTotal = Math.round(unitPrice * it.qty * 100) / 100;
          subtotal += lineTotal;
          return {
            productId: prod.id,
            quantity: fmt2(it.qty),
            unitPrice: fmt2(unitPrice),
            discountPercent: '0.00',
            taxRate: '20.00',
            totalPrice: fmt2(lineTotal),
          };
        });
        const taxAmount = Math.round(subtotal * 0.2 * 100) / 100;
        const totalAmount = Math.round((subtotal + taxAmount) * 100) / 100;
        const paidAmount = Math.round(totalAmount * sDef.paidPct * 100) / 100;

        const [sale] = await tx
          .insert(sales)
          .values({
            invoiceNumber: sDef.num,
            customerId: custId(sDef.cust),
            warehouseId: sDef.wh,
            status: sDef.status,
            stockApplied: true,
            saleDate: sDef.date,
            dueDate: sDef.due,
            subtotal: fmt2(subtotal),
            discountAmount: '0.00',
            taxRate: '20.00',
            taxAmount: fmt2(taxAmount),
            totalAmount: fmt2(totalAmount),
            paidAmount: fmt2(paidAmount),
            notes: `Vente en gros — ${sDef.num}`,
            createdBy: profileId ?? null,
          })
          .returning();

        await tx.insert(saleItems).values(lineRows.map((l) => ({ ...l, saleId: sale.id })));

        if (paidAmount > 0) {
          await tx.insert(payments).values({
            paymentNumber: `PAY-C-${sDef.num.slice(-4)}`,
            paymentType: 'CLIENT',
            saleId: sale.id,
            customerId: custId(sDef.cust),
            amount: fmt2(paidAmount),
            paymentMethod: sDef.cust === 0 ? 'Espèces' : 'Chèque',
            paymentDate: sDef.date,
            reference: `ENC-${sDef.num}`,
            notes: `Encaissement client ${sDef.num}`,
            createdBy: profileId ?? null,
          });
        }

        createdSales.push({ id: sale.id, invoiceNumber: sale.invoiceNumber, customerId: custId(sDef.cust) });
      }

      // 8. Operating Expenses
      await tx.insert(expenses).values([
        { title: 'Loyer Entrepôt Ain Sebaâ — Décembre', category: 'Loyer', amount: '18500.00', expenseDate: '2026-12-01', paymentMethod: 'Virement bancaire', description: 'Loyer mensuel entrepôt principal Casablanca', createdBy: profileId ?? null },
        { title: 'Loyer Dépôt Sidi Ghanem — Décembre', category: 'Loyer', amount: '9200.00', expenseDate: '2026-12-01', paymentMethod: 'Virement bancaire', description: 'Loyer mensuel dépôt Marrakech', createdBy: profileId ?? null },
        { title: 'Carburant & Maintenance Flotte Camions', category: 'Transport & Livraison', amount: '4850.00', expenseDate: '2026-12-10', paymentMethod: 'Carte bancaire', description: 'Tournées Casablanca - Rabat - Marrakech', createdBy: profileId ?? null },
        { title: 'Facture Lydec Électricité & Eau', category: 'Électricité & Eau', amount: '2340.00', expenseDate: '2026-12-12', paymentMethod: 'Virement bancaire', description: 'Consommation chambres froides et éclairage', createdBy: profileId ?? null },
        { title: 'Salaires Équipe Logistique & Magasin', category: 'Salaires', amount: '34000.00', expenseDate: '2026-12-05', paymentMethod: 'Virement bancaire', description: 'Paie équipe manutention et chauffeurs', createdBy: profileId ?? null },
      ]);

      // 9. Demo Documents with real SVG files on disk
      fs.mkdirSync(UPLOAD_DIR, { recursive: true });
      const doc1File = 'demo_facture_atlas_2026.svg';
      const doc2File = 'demo_bl_clm_2026.svg';
      fs.writeFileSync(
        path.join(UPLOAD_DIR, doc1File),
        createSampleSvgDocument(
          'FACTURE FOURNISSEUR N° FA-ATLAS-884',
          'Atlas Distribution SARL · Zone Industrielle Sidi Bernoussi, Casablanca · Date: 12/09/2026',
          [
            'BOI-001 | Eau Minérale Sidi Ali 1.5L (Pack 6)   | Qté: 80  | PU: 21.50 MAD | Total: 1 720.00 MAD',
            'BOI-002 | Eau Gazeuse Oulmès 1L (Pack 6)         | Qté: 40  | PU: 28.00 MAD | Total: 1 120.00 MAD',
            'BOI-004 | Soda Cola Classique 33cl (Pack 24)     | Qté: 50  | PU: 76.00 MAD | Total: 3 800.00 MAD',
          ],
          'TOTAL TTC (TVA 20% incluse) : 7 968.00 MAD',
        ),
      );
      fs.writeFileSync(
        path.join(UPLOAD_DIR, doc2File),
        createSampleSvgDocument(
          'BON DE LIVRAISON N° BL-CLM-412',
          'Centrale Laitière Maghrébine · Mohammedia · Date: 15/11/2026',
          [
            'LAI-015 | Lait UHT Entier Jaouda 1L (Carton 12)  | Qté: 50  | PU:  96.00 MAD | Total: 4 800.00 MAD',
            'LAI-016 | Beurre Doux Importé 250g (Carton 20)   | Qté: 15  | PU: 420.00 MAD | Total: 6 300.00 MAD',
            'LAI-017 | Fromage Fondu 24 Portions (Carton 24)  | Qté: 20  | PU: 390.00 MAD | Total: 7 800.00 MAD',
          ],
          'TOTAL TTC (TVA 20% incluse) : 22 680.00 MAD',
        ),
      );

      await tx.insert(documents).values([
        {
          title: 'Facture Atlas Distribution FA-ATLAS-884',
          documentType: 'Facture',
          referenceNumber: 'ACH-2026-0001',
          documentDate: '2026-09-12',
          fileName: 'Facture_Atlas_FA-884.svg',
          storedFileName: doc1File,
          mimeType: 'image/svg+xml',
          fileSize: fs.statSync(path.join(UPLOAD_DIR, doc1File)).size,
          fileUrl: '/api/documents/1/file',
          purchaseId: createdPurchases[0]?.id ?? null,
          supplierId: supId(0),
          ocrStatus: 'Validé',
          uploadedBy: profileId ?? null,
        },
        {
          title: 'Bon de livraison Centrale Laitière BL-CLM-412',
          documentType: 'Bon de livraison',
          referenceNumber: 'ACH-2026-0003',
          documentDate: '2026-11-15',
          fileName: 'BL_Centrale_Laitiere_412.svg',
          storedFileName: doc2File,
          mimeType: 'image/svg+xml',
          fileSize: fs.statSync(path.join(UPLOAD_DIR, doc2File)).size,
          fileUrl: '/api/documents/2/file',
          purchaseId: createdPurchases[2]?.id ?? null,
          supplierId: supId(2),
          ocrStatus: 'Validé',
          uploadedBy: profileId ?? null,
        },
      ]);

      // 10. Notifications for low stock, out of stock, unpaid invoices
      await tx.insert(notifications).values([
        {
          type: 'RUPTURE_STOCK',
          severity: 'danger',
          title: 'Rupture de stock : Couscous Moyen Dari 1Kg',
          message: 'Le produit EPI-014 est à 0 Fardeau dans tous les entrepôts.',
          entityType: 'product',
          entityId: insertedProducts[13].id,
        },
        {
          type: 'RUPTURE_STOCK',
          severity: 'danger',
          title: 'Rupture de stock : Savon Liquide Mains 5L',
          message: 'Le produit HYG-024 est à 0 Bidon dans tous les entrepôts.',
          entityType: 'product',
          entityId: insertedProducts[23].id,
        },
        {
          type: 'STOCK_FAIBLE',
          severity: 'warning',
          title: 'Stock faible : Café Moulu Asta Espresso 250g',
          message: 'Quantité restante : 10 Cartons (seuil minimum : 12).',
          entityType: 'product',
          entityId: insertedProducts[5].id,
        },
        {
          type: 'FACTURE_IMPAYEE',
          severity: 'warning',
          title: 'Facture impayée : FAC-2026-0005',
          message: 'Café & Pâtisserie Atlas — solde restant à encaisser.',
          entityType: 'sale',
          entityId: createdSales[4]?.id ?? null,
        },
      ]);
    });
  })().catch((err) => {
    seedPromise = null;
    throw err;
  });

  return seedPromise;
}
