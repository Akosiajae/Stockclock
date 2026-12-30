export type ProductCategory = 'Pharma' | 'Non-Pharma';

export type BatchRecordStatus = 'Active' | 'Sold Out' | 'Pulled';

export type ComputedBatchState =
  | 'Expired'
  | 'Pull-Out Due'
  | 'Expiring Soon'
  | 'Low Stock'
  | 'In Stock'
  | 'Sold Out'
  | 'Pulled';

export type AppTheme = 'system' | 'light' | 'dark';

export interface Batch {
  id: string;
  productId: string;
  batchNumber: string;
  quantity: number;
  expirationDate: string; // YYYY-MM-DD
  pullOutLeadDays: number; // 0-365
  status: BatchRecordStatus;
  locationNote: string;
  pulledAt: string | null;
  pulledNote: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  name: string;
  barcode: string;
  sku: string;
  category: ProductCategory;
  brand: string;
  supplier: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
  batches: Batch[];
}

export interface StoreSettings {
  storeName: string;
  urgentThresholdDays: number;
  warningThresholdDays: number;
  lowStockThreshold: number;
  defaultPullOutLeadDays: number;
  autoPullOutNotifications: boolean;
  dailySummaryNotifications: boolean;
  dailySummaryHour: number;
  theme: AppTheme;
}

export interface RgPolicyMeta {
  filename: string;
  uploadedAt: string;
  isDefault: boolean;
  rowCount: number;
}

export interface RgPolicyEntry {
  id: string;
  sku: string;
  description: string;
  barcode: string;
  category: ProductCategory;
  vendor: string;
  returnPolicyText: string;
  pullOutDays: number;
}

export interface BootstrapPayload {
  products: Product[];
  settings: StoreSettings;
  rgPolicyMeta: RgPolicyMeta;
  rgPolicyEntries: RgPolicyEntry[];
}

export interface BatchEvaluation {
  batch: Batch;
  product: Product;
  state: ComputedBatchState;
  pullOutDate: string;
  daysUntilExpiry: number;
  daysUntilPullOut: number;
  isPullOutDue: boolean;
  isExpired: boolean;
  isExpiringSoon: boolean;
  isLowStock: boolean;
  isUrgent: boolean;
  progressPercent: number;
}

export interface ReceiptRow {
  id: string;
  barcode: string;
  description: string;
  quantity: number;
  batchNumber: string;
  expirationDate: string; // YYYY-MM-DD or ''
  matchedPolicy: RgPolicyEntry | null;
  matchType: 'exact-barcode' | 'trimmed-barcode' | 'sku' | 'description' | 'manual' | 'none';
  autoAdded: boolean;
  addedProductId?: string;
  addedBatchId?: string;
  addedAt?: string;
}

export interface ToastNotification {
  id: string;
  title: string;
  body: string;
  tone: 'danger' | 'warning' | 'success' | 'info';
  timestamp: string;
  category?: string;
}
