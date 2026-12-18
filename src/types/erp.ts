export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  phone: string | null;
  roleId: number | null;
  roleName: 'Administrateur' | 'Gestionnaire' | 'Employé' | string;
  isActive: boolean;
  avatarUrl: string | null;
  permissions: string[];
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  color: string | null;
}

export interface Product {
  id: number;
  name: string;
  sku: string;
  barcode: string | null;
  imageUrl: string | null;
  categoryId: number | null;
  categoryName?: string;
  supplierId: number | null;
  supplierName?: string;
  brand: string | null;
  description: string | null;
  purchasePrice: string;
  wholesalePrice: string;
  retailPrice: string;
  minSellingPrice: string;
  currentQuantity: string;
  minStockThreshold: string;
  unit: string;
  isActive: boolean;
  createdAt: string;
  stockBreakdown?: Array<{ warehouseId: number; warehouseName: string; quantity: number }>;
}

export interface Warehouse {
  id: number;
  name: string;
  code: string;
  address: string | null;
  city: string | null;
  managerName: string | null;
  phone: string | null;
  isDefault: boolean;
  isActive: boolean;
  totalUnits?: number;
  valuation?: number;
  distinctProducts?: number;
  inventory?: Array<{
    warehouseId: number;
    productId: number;
    quantity: string;
    productName: string;
    sku: string;
    unit: string;
    purchasePrice: string;
    wholesalePrice: string;
    minStockThreshold: string;
  }>;
}

export interface Customer {
  id: number;
  name: string;
  companyName: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  taxId: string | null;
  notes: string | null;
  invoicesCount?: number;
  paymentsCount?: number;
  totalPurchased?: number;
  totalPaid?: number;
  outstandingBalance?: number;
}

export interface Supplier {
  id: number;
  companyName: string;
  contactPerson: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  taxId: string | null;
  notes: string | null;
  purchasesCount?: number;
  paymentsCount?: number;
  totalPurchased?: number;
  totalPaid?: number;
  outstandingDebt?: number;
}

export interface Purchase {
  id: number;
  purchaseNumber: string;
  supplierId: number;
  supplierName?: string;
  warehouseId: number;
  warehouseName?: string;
  status: string;
  stockApplied: boolean;
  purchaseDate: string;
  dueDate: string | null;
  subtotal: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  paymentStatus: string;
  notes: string | null;
}

export interface Sale {
  id: number;
  invoiceNumber: string;
  customerId: number;
  customerName?: string;
  warehouseId: number;
  warehouseName?: string;
  status: string;
  stockApplied: boolean;
  saleDate: string;
  dueDate: string | null;
  subtotal: string;
  discountAmount: string;
  taxRate: string;
  taxAmount: string;
  totalAmount: string;
  paidAmount: string;
  notes: string | null;
}

export interface PaymentRecord {
  id: number;
  paymentNumber: string;
  paymentType: 'CLIENT' | 'FOURNISSEUR';
  saleId: number | null;
  purchaseId: number | null;
  customerId: number | null;
  supplierId: number | null;
  partyName?: string;
  documentNumber?: string;
  amount: string;
  paymentMethod: string;
  paymentDate: string;
  reference: string | null;
  notes: string | null;
}

export interface ExpenseRecord {
  id: number;
  title: string;
  category: string;
  amount: string;
  expenseDate: string;
  paymentMethod: string;
  description: string | null;
  receiptUrl: string | null;
}

export interface DocumentRecord {
  id: number;
  title: string;
  documentType: string;
  referenceNumber: string | null;
  documentDate: string | null;
  fileName: string;
  mimeType: string;
  fileSize: number;
  fileUrl: string;
  purchaseId: number | null;
  saleId: number | null;
  supplierId: number | null;
  customerId: number | null;
  supplierName?: string | null;
  customerName?: string | null;
  ocrStatus: string;
  ocrRawData: any;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  severity: 'info' | 'warning' | 'danger';
  title: string;
  message: string;
  entityType: string | null;
  entityId: number | null;
  isRead: boolean;
  createdAt: string;
}

export type ActiveTab =
  | 'dashboard'
  | 'products'
  | 'stock'
  | 'warehouses'
  | 'purchases'
  | 'sales'
  | 'documents'
  | 'customers'
  | 'suppliers'
  | 'finance'
  | 'reports'
  | 'admin';
