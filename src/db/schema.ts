import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// 1. Roles
export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(), // 'Administrateur' | 'Gestionnaire' | 'Employé'
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 2. Permissions
export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  label: text('label').notNull(),
  module: text('module').notNull(),
  description: text('description'),
});

// Role -> Permissions mapping
export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id')
      .references(() => roles.id, { onDelete: 'cascade' })
      .notNull(),
    permissionId: integer('permission_id')
      .references(() => permissions.id, { onDelete: 'cascade' })
      .notNull(),
  },
  (table) => [
    uniqueIndex('role_permissions_unique_idx').on(table.roleId, table.permissionId),
  ],
);

// 3. Profiles (Users)
export const profiles = pgTable(
  'profiles',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    roleId: integer('role_id').references(() => roles.id),
    roleName: text('role_name').notNull().default('Employé'),
    customPermissions: jsonb('custom_permissions').$type<string[]>().default([]).notNull(),
    isActive: boolean('is_active').default(true).notNull(),
    passwordHash: text('password_hash'),
    resetTokenHash: text('reset_token_hash'),
    resetTokenExpiresAt: timestamp('reset_token_expires_at'),
    avatarUrl: text('avatar_url'),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('profiles_email_idx').on(table.email),
    index('profiles_role_idx').on(table.roleId),
  ],
);

// 4. Categories
export const categories = pgTable('categories', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  description: text('description'),
  color: text('color').default('#0F766E'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 5. Suppliers
export const suppliers = pgTable(
  'suppliers',
  {
    id: serial('id').primaryKey(),
    companyName: text('company_name').notNull(),
    contactPerson: text('contact_person'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    city: text('city'),
    taxId: text('tax_id'), // ICE / Identifiant Fiscal
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('suppliers_company_idx').on(table.companyName)],
);

// 6. Customers
export const customers = pgTable(
  'customers',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    companyName: text('company_name'),
    phone: text('phone'),
    email: text('email'),
    address: text('address'),
    city: text('city'),
    taxId: text('tax_id'), // ICE / Identifiant Fiscal
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('customers_name_idx').on(table.name)],
);

// 7. Products
export const products = pgTable(
  'products',
  {
    id: serial('id').primaryKey(),
    name: text('name').notNull(),
    sku: text('sku').notNull().unique(),
    barcode: text('barcode').unique(),
    imageUrl: text('image_url'),
    categoryId: integer('category_id').references(() => categories.id, { onDelete: 'set null' }),
    brand: text('brand'),
    description: text('description'),
    purchasePrice: numeric('purchase_price', { precision: 12, scale: 2 }).default('0.00').notNull(),
    wholesalePrice: numeric('wholesale_price', { precision: 12, scale: 2 }).default('0.00').notNull(),
    retailPrice: numeric('retail_price', { precision: 12, scale: 2 }).default('0.00').notNull(),
    minSellingPrice: numeric('min_selling_price', { precision: 12, scale: 2 }).default('0.00').notNull(),
    currentQuantity: numeric('current_quantity', { precision: 12, scale: 2 }).default('0.00').notNull(),
    minStockThreshold: numeric('min_stock_threshold', { precision: 12, scale: 2 }).default('10.00').notNull(),
    unit: text('unit').default('Pièce').notNull(),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    isActive: boolean('is_active').default(true).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('products_name_idx').on(table.name),
    index('products_category_idx').on(table.categoryId),
    index('products_supplier_idx').on(table.supplierId),
  ],
);

// 8. Product Images
export const productImages = pgTable(
  'product_images',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    url: text('url').notNull(),
    fileName: text('file_name'),
    isPrimary: boolean('is_primary').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('product_images_product_idx').on(table.productId)],
);

// 9. Warehouses
export const warehouses = pgTable('warehouses', {
  id: serial('id').primaryKey(),
  name: text('name').notNull().unique(),
  code: text('code').notNull().unique(),
  address: text('address'),
  city: text('city'),
  managerName: text('manager_name'),
  phone: text('phone'),
  isDefault: boolean('is_default').default(false).notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// 10. Warehouse Stock
export const warehouseStock = pgTable(
  'warehouse_stock',
  {
    id: serial('id').primaryKey(),
    warehouseId: integer('warehouse_id')
      .references(() => warehouses.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).default('0.00').notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('warehouse_stock_wh_prod_idx').on(table.warehouseId, table.productId),
    index('warehouse_stock_product_idx').on(table.productId),
  ],
);

// 11. Stock Movements
export const stockMovements = pgTable(
  'stock_movements',
  {
    id: serial('id').primaryKey(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'cascade' })
      .notNull(),
    warehouseId: integer('warehouse_id')
      .references(() => warehouses.id, { onDelete: 'cascade' })
      .notNull(),
    targetWarehouseId: integer('target_warehouse_id').references(() => warehouses.id, {
      onDelete: 'set null',
    }),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull(), // signed delta
    previousQuantity: numeric('previous_quantity', { precision: 12, scale: 2 }).notNull(),
    newQuantity: numeric('new_quantity', { precision: 12, scale: 2 }).notNull(),
    movementType: text('movement_type').notNull(), // 'ENTREE' | 'SORTIE' | 'AJUSTEMENT' | 'TRANSFERT_SORTIE' | 'TRANSFERT_ENTREE' | 'CORRECTION' | 'ACHAT' | 'VENTE' | 'ANNULATION_ACHAT' | 'ANNULATION_VENTE'
    referenceType: text('reference_type'), // 'purchase' | 'sale' | 'manual' | 'transfer'
    referenceId: integer('reference_id'),
    referenceNumber: text('reference_number'),
    userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    userName: text('user_name'),
    notes: text('notes'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('stock_movements_product_idx').on(table.productId),
    index('stock_movements_warehouse_idx').on(table.warehouseId),
    index('stock_movements_ref_idx').on(table.referenceType, table.referenceId),
    index('stock_movements_date_idx').on(table.createdAt),
  ],
);

// 12. Purchases
export const purchases = pgTable(
  'purchases',
  {
    id: serial('id').primaryKey(),
    purchaseNumber: text('purchase_number').notNull().unique(),
    supplierId: integer('supplier_id')
      .references(() => suppliers.id, { onDelete: 'restrict' })
      .notNull(),
    warehouseId: integer('warehouse_id')
      .references(() => warehouses.id, { onDelete: 'restrict' })
      .notNull(),
    status: text('status').default('Brouillon').notNull(), // 'Brouillon' | 'En attente' | 'Confirmé' | 'Reçu' | 'Partiellement reçu' | 'Annulé'
    stockApplied: boolean('stock_applied').default(false).notNull(),
    purchaseDate: text('purchase_date').notNull(), // YYYY-MM-DD
    dueDate: text('due_date'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).default('0.00').notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).default('20.00').notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    paymentStatus: text('payment_status').default('Impayée').notNull(), // 'Payée' | 'Partiellement payée' | 'Impayée'
    notes: text('notes'),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('purchases_supplier_idx').on(table.supplierId),
    index('purchases_status_idx').on(table.status),
    index('purchases_date_idx').on(table.purchaseDate),
  ],
);

// 13. Purchase Items
export const purchaseItems = pgTable(
  'purchase_items',
  {
    id: serial('id').primaryKey(),
    purchaseId: integer('purchase_id')
      .references(() => purchases.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'restrict' })
      .notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull(),
    receivedQuantity: numeric('received_quantity', { precision: 12, scale: 2 }).default('0.00').notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0.00').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).default('20.00').notNull(),
    totalPrice: numeric('total_price', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('purchase_items_purchase_idx').on(table.purchaseId)],
);

// 14. Sales
export const sales = pgTable(
  'sales',
  {
    id: serial('id').primaryKey(),
    invoiceNumber: text('invoice_number').notNull().unique(),
    customerId: integer('customer_id')
      .references(() => customers.id, { onDelete: 'restrict' })
      .notNull(),
    warehouseId: integer('warehouse_id')
      .references(() => warehouses.id, { onDelete: 'restrict' })
      .notNull(),
    status: text('status').default('Brouillon').notNull(), // 'Brouillon' | 'Confirmée' | 'Payée' | 'Partiellement payée' | 'Impayée' | 'Annulée'
    stockApplied: boolean('stock_applied').default(false).notNull(),
    saleDate: text('sale_date').notNull(), // YYYY-MM-DD
    dueDate: text('due_date'),
    subtotal: numeric('subtotal', { precision: 12, scale: 2 }).default('0.00').notNull(),
    discountAmount: numeric('discount_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).default('20.00').notNull(),
    taxAmount: numeric('tax_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    totalAmount: numeric('total_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    paidAmount: numeric('paid_amount', { precision: 12, scale: 2 }).default('0.00').notNull(),
    notes: text('notes'),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [
    index('sales_customer_idx').on(table.customerId),
    index('sales_status_idx').on(table.status),
    index('sales_date_idx').on(table.saleDate),
  ],
);

// 15. Sale Items
export const saleItems = pgTable(
  'sale_items',
  {
    id: serial('id').primaryKey(),
    saleId: integer('sale_id')
      .references(() => sales.id, { onDelete: 'cascade' })
      .notNull(),
    productId: integer('product_id')
      .references(() => products.id, { onDelete: 'restrict' })
      .notNull(),
    quantity: numeric('quantity', { precision: 12, scale: 2 }).notNull(),
    unitPrice: numeric('unit_price', { precision: 12, scale: 2 }).notNull(),
    discountPercent: numeric('discount_percent', { precision: 5, scale: 2 }).default('0.00').notNull(),
    taxRate: numeric('tax_rate', { precision: 5, scale: 2 }).default('20.00').notNull(),
    totalPrice: numeric('total_price', { precision: 12, scale: 2 }).notNull(),
  },
  (table) => [index('sale_items_sale_idx').on(table.saleId)],
);

// 16. Payments
export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    paymentNumber: text('payment_number').notNull().unique(),
    paymentType: text('payment_type').notNull(), // 'CLIENT' | 'FOURNISSEUR'
    saleId: integer('sale_id').references(() => sales.id, { onDelete: 'set null' }),
    purchaseId: integer('purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    paymentMethod: text('payment_method').notNull(), // 'Espèces' | 'Virement bancaire' | 'Chèque' | 'Effet de commerce' | 'Carte bancaire'
    paymentDate: text('payment_date').notNull(), // YYYY-MM-DD
    reference: text('reference'),
    notes: text('notes'),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('payments_sale_idx').on(table.saleId),
    index('payments_purchase_idx').on(table.purchaseId),
    index('payments_date_idx').on(table.paymentDate),
  ],
);

// 17. Expenses
export const expenses = pgTable(
  'expenses',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    amount: numeric('amount', { precision: 12, scale: 2 }).notNull(),
    expenseDate: text('expense_date').notNull(),
    paymentMethod: text('payment_method').notNull(),
    description: text('description'),
    receiptUrl: text('receipt_url'),
    createdBy: integer('created_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('expenses_date_idx').on(table.expenseDate)],
);

// 18. Documents (Documents & Scanner IA)
export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    title: text('title').notNull(),
    documentType: text('document_type').notNull(), // 'Facture' | 'Bon de livraison' | 'Bon de commande' | 'Reçu' | 'Autre'
    referenceNumber: text('reference_number'),
    documentDate: text('document_date'),
    fileName: text('file_name').notNull(),
    storedFileName: text('stored_file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    fileSize: integer('file_size').notNull(),
    fileUrl: text('file_url').notNull(),
    purchaseId: integer('purchase_id').references(() => purchases.id, { onDelete: 'set null' }),
    saleId: integer('sale_id').references(() => sales.id, { onDelete: 'set null' }),
    supplierId: integer('supplier_id').references(() => suppliers.id, { onDelete: 'set null' }),
    customerId: integer('customer_id').references(() => customers.id, { onDelete: 'set null' }),
    ocrStatus: text('ocr_status').default('Non analysé').notNull(), // 'Non analysé' | 'Analysé' | 'Validé'
    ocrRawData: jsonb('ocr_raw_data'),
    uploadedBy: integer('uploaded_by').references(() => profiles.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('documents_type_idx').on(table.documentType),
    index('documents_ref_idx').on(table.referenceNumber),
  ],
);

// 19. Notifications
export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    type: text('type').notNull(),
    severity: text('severity').default('info').notNull(), // 'info' | 'warning' | 'danger'
    title: text('title').notNull(),
    message: text('message').notNull(),
    entityType: text('entity_type'),
    entityId: integer('entity_id'),
    isRead: boolean('is_read').default(false).notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('notifications_read_idx').on(table.isRead)],
);

// 20. Activity Logs
export const activityLogs = pgTable(
  'activity_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => profiles.id, { onDelete: 'set null' }),
    userName: text('user_name'),
    action: text('action').notNull(),
    module: text('module').notNull(),
    entityType: text('entity_type'),
    entityId: integer('entity_id'),
    details: jsonb('details'),
    ipAddress: text('ip_address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    index('activity_logs_user_idx').on(table.userId),
    index('activity_logs_module_idx').on(table.module),
    index('activity_logs_created_idx').on(table.createdAt),
  ],
);

// Relations
export const rolesRelations = relations(roles, ({ many }) => ({
  profiles: many(profiles),
  rolePermissions: many(rolePermissions),
}));

export const productsRelations = relations(products, ({ one, many }) => ({
  category: one(categories, { fields: [products.categoryId], references: [categories.id] }),
  supplier: one(suppliers, { fields: [products.supplierId], references: [suppliers.id] }),
  images: many(productImages),
  warehouseStocks: many(warehouseStock),
  movements: many(stockMovements),
}));

export const purchasesRelations = relations(purchases, ({ one, many }) => ({
  supplier: one(suppliers, { fields: [purchases.supplierId], references: [suppliers.id] }),
  warehouse: one(warehouses, { fields: [purchases.warehouseId], references: [warehouses.id] }),
  items: many(purchaseItems),
}));

export const salesRelations = relations(sales, ({ one, many }) => ({
  customer: one(customers, { fields: [sales.customerId], references: [customers.id] }),
  warehouse: one(warehouses, { fields: [sales.warehouseId], references: [warehouses.id] }),
  items: many(saleItems),
}));
