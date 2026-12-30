import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Clock,
  LayoutDashboard,
  Menu,
  Moon,
  Package,
  ScanBarcode,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type {
  Batch,
  BatchEvaluation,
  BatchRecordStatus,
  Product,
  ProductCategory,
  ReceiptRow,
  RgPolicyEntry,
  RgPolicyMeta,
  StoreSettings,
  ToastNotification,
} from './types.ts';
import { api, triggerDesktopNotification } from './api.ts';
import {
  computeDashboardSummary,
  getLocalTodayIso,
} from './utils/dateAndStatus.ts';
import { normalizeCode, stripLeadingZeros } from './utils/rgPolicyParser.ts';
import { DashboardView } from './components/DashboardView.tsx';
import { InventoryView } from './components/InventoryView.tsx';
import { ScanWorkspaceView, type ScanWorkspaceMode } from './components/ScanWorkspaceView.tsx';
import { AlertsView } from './components/AlertsView.tsx';
import { ProductFormModal, type ProductFormPrefill } from './components/ProductFormModal.tsx';
import { BatchFormModal } from './components/BatchFormModal.tsx';
import { StoreSettingsModal } from './components/StoreSettingsModal.tsx';
import { ToastStack } from './components/ToastStack.tsx';

type NavSection = 'dashboard' | 'inventory' | 'scan' | 'alerts';

const DEFAULT_SETTINGS: StoreSettings = {
  storeName: 'StockClock Pharmacy',
  urgentThresholdDays: 14,
  warningThresholdDays: 45,
  lowStockThreshold: 10,
  defaultPullOutLeadDays: 60,
  autoPullOutNotifications: true,
  dailySummaryNotifications: true,
  dailySummaryHour: 8,
  theme: 'light',
};

const DEFAULT_POLICY_META: RgPolicyMeta = {
  filename: 'Default_RG_Policy_2026.csv',
  uploadedAt: '',
  isDefault: true,
  rowCount: 0,
};

export default function App() {
  const [section, setSection] = useState<NavSection>('dashboard');
  const [scanMode, setScanMode] = useState<ScanWorkspaceMode>('barcode');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [products, setProducts] = useState<Product[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [rgPolicyMeta, setRgPolicyMeta] = useState<RgPolicyMeta>(DEFAULT_POLICY_META);
  const [rgPolicyEntries, setRgPolicyEntries] = useState<RgPolicyEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedProductId, setSelectedProductId] = useState<string | null>(null);
  const [pullingBatchId, setPullingBatchId] = useState<string | null>(null);

  // Modals
  const [productModal, setProductModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    product?: Product;
    prefill?: ProductFormPrefill;
  }>({ open: false, mode: 'create' });

  const [batchModal, setBatchModal] = useState<{
    open: boolean;
    mode: 'create' | 'edit';
    product?: Product;
    batch?: Batch;
  }>({ open: false, mode: 'create' });

  const [settingsModalOpen, setSettingsModalOpen] = useState(false);
  const [toasts, setToasts] = useState<ToastNotification[]>([]);
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined' && window.matchMedia
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false
  );

  const autoAlertCheckedRef = useRef(false);

  const pushToast = useCallback(
    (
      title: string,
      body: string,
      tone: ToastNotification['tone'] = 'info',
      category = 'Windows Alert',
      alsoFireNative = false
    ) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      setToasts((prev) => [{ id, title, body, tone, timestamp, category }, ...prev].slice(0, 4));

      if (alsoFireNative) {
        triggerDesktopNotification(title, body);
      }

      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 6500);
    },
    []
  );

  const refreshData = useCallback(async () => {
    try {
      const payload = await api.bootstrap();
      setProducts(payload.products);
      setSettings(payload.settings);
      setRgPolicyMeta(payload.rgPolicyMeta);
      setRgPolicyEntries(payload.rgPolicyEntries);
      setLoadError(null);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load StockClock database.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshData();
  }, [refreshData]);

  // Listen to OS system color scheme changes
  useEffect(() => {
    if (!window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handler = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches);
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);

  const isDark =
    settings.theme === 'dark' || (settings.theme === 'system' && systemPrefersDark);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  const todayIso = getLocalTodayIso();
  const dashboardSummary = useMemo(
    () => computeDashboardSummary(products, settings, todayIso),
    [products, settings, todayIso]
  );

  // Scheduled daily summary & pull-out reminder interval (fires at configured hour, never blocks initial paint)
  useEffect(() => {
    if (loading || !settings.autoPullOutNotifications) return;
    const timer = window.setInterval(() => {
      const now = new Date();
      if (
        settings.dailySummaryNotifications &&
        now.getHours() === settings.dailySummaryHour &&
        now.getMinutes() === 0 &&
        !autoAlertCheckedRef.current
      ) {
        autoAlertCheckedRef.current = true;
        const { pullOutDue, expired } = dashboardSummary.counts;
        const expiringTodayCount = dashboardSummary.lists.expiringToday.length;
        if (expiringTodayCount > 0 || pullOutDue > 0 || expired > 0) {
          pushToast(
            'Scheduled Daily Expiration Summary',
            `${pullOutDue} pull-out due · ${expired} expired · ${expiringTodayCount} expiring today in ${settings.storeName}.`,
            expired > 0 ? 'danger' : 'warning',
            'Scheduled Pull-Out',
            true
          );
        }
      }
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [loading, settings, dashboardSummary, pushToast]);

  async function handleQuickToggleTheme() {
    const nextTheme = isDark ? 'light' : 'dark';
    setSettings((prev) => ({ ...prev, theme: nextTheme }));
    try {
      const saved = await api.updateSettings({ theme: nextTheme });
      setSettings(saved);
    } catch {
      // keep optimistic UI
    }
  }

  async function handleSaveSettings(next: StoreSettings) {
    const saved = await api.updateSettings(next);
    setSettings(saved);
    pushToast('Settings Saved', 'Store thresholds and preferences updated.', 'success', 'Settings');
  }

  async function handleSaveProduct(payload: {
    id?: string;
    name: string;
    barcode: string;
    sku: string;
    category: ProductCategory;
    brand: string;
    supplier: string;
    notes: string;
    initialBatch?: {
      batchNumber: string;
      quantity: number;
      expirationDate: string;
      pullOutLeadDays: number;
      locationNote: string;
    };
  }) {
    if (payload.id) {
      const updated = await api.updateProduct(payload.id, payload);
      setProducts((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
      pushToast('Product Updated', `${updated.name} changes saved to local SQLite.`, 'success', 'Inventory');
    } else {
      const created = await api.createProduct(payload);
      setProducts((prev) => [created, ...prev]);
      setSelectedProductId(created.id);
      pushToast('Product Added', `${created.name} added to inventory.`, 'success', 'Inventory');
    }
  }

  async function handleDeleteProduct(product: Product) {
    await api.deleteProduct(product.id);
    setProducts((prev) => prev.filter((p) => p.id !== product.id));
    if (selectedProductId === product.id) {
      setSelectedProductId(null);
    }
    pushToast('Product Removed', `${product.name} deleted from inventory.`, 'info', 'Inventory');
  }

  async function handleSaveBatch(payload: {
    batchId?: string;
    productId: string;
    batchNumber: string;
    quantity: number;
    expirationDate: string;
    pullOutLeadDays: number;
    status: BatchRecordStatus;
    locationNote: string;
  }) {
    if (payload.batchId) {
      const updated = await api.updateBatch(payload.batchId, payload);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === payload.productId
            ? { ...p, batches: p.batches.map((b) => (b.id === updated.id ? updated : b)) }
            : p
        )
      );
      pushToast('Batch Updated', `Batch expiration (${updated.expirationDate}) updated.`, 'success', 'Batches');
    } else {
      const created = await api.createBatch(payload.productId, payload);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === payload.productId ? { ...p, batches: [...p.batches, created] } : p
        )
      );
      pushToast('Batch Added', `Added ${created.quantity} units expiring ${created.expirationDate}.`, 'success', 'Batches');
    }
  }

  async function handleAdjustBatchQty(batch: Batch, delta: number) {
    const nextQty = Math.max(0, batch.quantity + delta);
    const updated = await api.updateBatch(batch.id, { quantity: nextQty });
    setProducts((prev) =>
      prev.map((p) =>
        p.id === batch.productId
          ? { ...p, batches: p.batches.map((b) => (b.id === updated.id ? updated : b)) }
          : p
      )
    );
  }

  async function handlePullBatchById(batchId: string, productName: string) {
    setPullingBatchId(batchId);
    try {
      const pulled = await api.pullBatch(batchId);
      setProducts((prev) =>
        prev.map((p) =>
          p.id === pulled.productId
            ? { ...p, batches: p.batches.map((b) => (b.id === pulled.id ? pulled : b)) }
            : p
        )
      );
      pushToast(
        'Batch Pulled & Quarantined',
        `${productName} (${pulled.batchNumber || 'No Batch #'}) locked as Pulled on ${pulled.pulledAt}.`,
        'success',
        'Pull-Out Complete'
      );
    } finally {
      setPullingBatchId(null);
    }
  }

  async function handleDeleteBatchById(batchId: string) {
    await api.deleteBatch(batchId);
    setProducts((prev) =>
      prev.map((p) => ({
        ...p,
        batches: p.batches.filter((b) => b.id !== batchId),
      }))
    );
    pushToast('Batch Deleted', 'Batch entry removed from database.', 'info', 'Batches');
  }

  async function handleUploadRgPolicy(filename: string, contentBase64: string) {
    const saved = await api.uploadRgPolicy(filename, contentBase64);
    setRgPolicyMeta(saved.meta);
    setRgPolicyEntries(saved.entries);
    pushToast(
      'RG Policy Updated',
      `${saved.meta.filename} loaded (${saved.meta.rowCount} policy rules).`,
      'success',
      'RG Policy'
    );
  }

  async function handleResetRgPolicy() {
    const reset = await api.resetRgPolicy();
    setRgPolicyMeta(reset.meta);
    setRgPolicyEntries(reset.entries);
    pushToast('RG Policy Reset', 'Restored default RG Policy catalog.', 'info', 'RG Policy');
  }

  const handleAutoAddReceiptRow = useCallback(
    async (row: ReceiptRow) => {
      const policy = row.matchedPolicy;
      if (!policy) throw new Error('RG Policy match required before auto-add.');

      const normRowBarcode = normalizeCode(row.barcode);
      const trimRowBarcode = stripLeadingZeros(row.barcode);
      const normPolicySku = normalizeCode(policy.sku);

      const existing = products.find((p) => {
        const pb = normalizeCode(p.barcode);
        const ps = normalizeCode(p.sku);
        return (
          (normRowBarcode && pb && (pb === normRowBarcode || stripLeadingZeros(pb) === trimRowBarcode)) ||
          (normPolicySku && ps === normPolicySku)
        );
      });

      if (existing) {
        const batch = await api.createBatch(existing.id, {
          batchNumber: row.batchNumber,
          quantity: row.quantity,
          expirationDate: row.expirationDate,
          pullOutLeadDays: policy.pullOutDays,
          locationNote: 'Received via Delivery Table Auto-Add',
        });
        setProducts((prev) =>
          prev.map((p) =>
            p.id === existing.id ? { ...p, batches: [...p.batches, batch] } : p
          )
        );
        pushToast(
          'Batch Auto-Added',
          `${existing.name} (+${row.quantity} units, Exp ${row.expirationDate}) added via RG Policy.`,
          'success',
          'Auto-Add'
        );
        return { productId: existing.id, batchId: batch.id, createdNewProduct: false };
      }

      const created = await api.createProduct({
        name: row.description || policy.description,
        barcode: row.barcode || policy.barcode,
        sku: policy.sku,
        category: policy.category,
        brand: '',
        supplier: policy.vendor,
        notes: `${policy.description} · RG Policy: ${policy.returnPolicyText}`,
        initialBatch: {
          batchNumber: row.batchNumber,
          quantity: row.quantity,
          expirationDate: row.expirationDate,
          pullOutLeadDays: policy.pullOutDays,
          locationNote: 'Received via Delivery Table Auto-Add',
        },
      });
      setProducts((prev) => [created, ...prev]);
      pushToast(
        'Product Auto-Added',
        `${created.name} (${row.quantity} units, Exp ${row.expirationDate}) created via RG Policy.`,
        'success',
        'Auto-Add'
      );
      return {
        productId: created.id,
        batchId: created.batches[0]?.id ?? '',
        createdNewProduct: true,
      };
    },
    [products, pushToast]
  );

  function handleTestNotification() {
    const { pullOutDue, expired, expiringSoon } = dashboardSummary.counts;
    const summaryText = `${pullOutDue} Pull-Out Due · ${expired} Expired · ${expiringSoon} Expiring Soon in ${settings.storeName} (Daily summary at ${String(
      settings.dailySummaryHour
    ).padStart(2, '0')}:00).`;

    pushToast(
      'Daily Expiration Summary',
      summaryText,
      expired > 0 ? 'danger' : pullOutDue > 0 ? 'warning' : 'success',
      'Windows Notification',
      true
    );
  }

  function handleInspectProduct(productId: string) {
    setSelectedProductId(productId);
    setSection('inventory');
  }

  const urgentAlertCount = dashboardSummary.counts.pullOutDue + dashboardSummary.counts.expired;

  const navItems: Array<{
    id: NavSection;
    label: string;
    icon: typeof LayoutDashboard;
    count?: number;
  }> = [
    { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
    { id: 'inventory', label: 'Inventory', icon: Package, count: products.length },
    { id: 'scan', label: 'Scan', icon: ScanBarcode },
    { id: 'alerts', label: 'Alerts', icon: Bell, count: urgentAlertCount },
  ];

  const sectionTitle =
    section === 'dashboard'
      ? 'Dashboard'
      : section === 'inventory'
      ? 'Inventory'
      : section === 'scan'
      ? 'Scan Workspace'
      : 'Alerts';

  return (
    <div className="min-h-screen flex text-slate-900 dark:text-slate-100">
      {/* Persistent Desktop Left Sidebar */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 glass-sidebar z-30">
        <div className="px-5 py-5 border-b border-slate-200/75 dark:border-slate-800/75">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-sky-600 text-white flex items-center justify-center shrink-0">
              <Clock className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <p className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-white leading-none">
                StockClock
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 truncate">
                Beat the clock on every shelf.
              </p>
            </div>
          </div>
        </div>

        <nav aria-label="Primary navigation" className="flex-1 p-3 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSection(item.id)}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-600 text-white shadow-sm'
                    : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/65 dark:hover:bg-slate-800/65'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {typeof item.count === 'number' && item.count > 0 && (
                  <span
                    className={`font-mono text-xs tabular-nums ${
                      active
                        ? 'text-sky-100'
                        : item.id === 'alerts'
                        ? 'text-orange-600 dark:text-orange-400 font-semibold'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  >
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200/75 dark:border-slate-800/75 text-xs text-slate-500 dark:text-slate-400 space-y-1">
          <p className="font-medium text-slate-700 dark:text-slate-300 truncate">
            {settings.storeName}
          </p>
          <p className="font-mono text-[11px] truncate">RG Policy: {rgPolicyMeta.filename}</p>
        </div>
      </aside>

      {/* Mobile Drawer Navigation */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-xs"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 max-w-[80vw] glass-modal h-full flex flex-col z-10">
            <div className="px-5 py-4 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="w-7 h-7 rounded-lg bg-sky-600 text-white flex items-center justify-center">
                  <Clock className="w-4 h-4" />
                </div>
                <span className="font-display font-bold text-slate-900 dark:text-white">
                  StockClock
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close navigation menu"
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-200/70 dark:hover:bg-slate-800/70"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav aria-label="Mobile navigation" className="p-3 space-y-1 flex-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = section === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                      active
                        ? 'bg-sky-600 text-white'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/65 dark:hover:bg-slate-800/65'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      <span>{item.label}</span>
                    </span>
                    {typeof item.count === 'number' && item.count > 0 && (
                      <span className="font-mono text-xs tabular-nums">{item.count}</span>
                    )}
                  </button>
                );
              })}
            </nav>
          </aside>
        </div>
      )}

      {/* Main Content Column */}
      <div className="flex-1 lg:pl-64 flex flex-col min-w-0">
        {/* Clean Top Bar */}
        <header className="sticky top-0 z-20 glass-topbar px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70"
            >
              <Menu className="w-5 h-5" />
            </button>
            <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
              {sectionTitle}
            </span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={handleQuickToggleTheme}
              aria-label={isDark ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300/80 dark:border-slate-700/80 bg-white/70 dark:bg-slate-900/70 text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              {isDark ? <Sun className="w-3.5 h-3.5 text-amber-400" /> : <Moon className="w-3.5 h-3.5 text-slate-600" />}
              <span>{isDark ? 'Light' : 'Dark'}</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
            >
              <Settings className="w-3.5 h-3.5" />
              <span>Store Settings</span>
            </button>
          </div>
        </header>

        {/* Active View Viewport */}
        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">
          {loading ? (
            <div className="glass-surface rounded-2xl p-8 space-y-4 animate-pulse">
              <div className="h-6 w-56 bg-slate-200 dark:bg-slate-800 rounded" />
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-4 pt-2">
                {Array.from({ length: 6 }).map((_, idx) => (
                  <div key={idx} className="h-16 bg-slate-200/80 dark:bg-slate-800/80 rounded-xl" />
                ))}
              </div>
            </div>
          ) : loadError ? (
            <div className="glass-surface rounded-2xl p-8 text-center space-y-3">
              <p className="text-sm font-semibold text-red-600 dark:text-red-400">{loadError}</p>
              <button
                type="button"
                onClick={refreshData}
                className="px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700"
              >
                Retry Connection
              </button>
            </div>
          ) : section === 'dashboard' ? (
            <DashboardView
              summary={dashboardSummary}
              settings={settings}
              pullingBatchId={pullingBatchId}
              onQuickScanBarcode={() => {
                setScanMode('barcode');
                setSection('scan');
              }}
              onQuickAutoAddTable={() => {
                setScanMode('receipt-table');
                setSection('scan');
              }}
              onQuickAddProduct={() =>
                setProductModal({ open: true, mode: 'create' })
              }
              onTestNotification={handleTestNotification}
              onPullBatch={(ev: BatchEvaluation) =>
                handlePullBatchById(ev.batch.id, ev.product.name)
              }
              onInspectProduct={handleInspectProduct}
            />
          ) : section === 'inventory' ? (
            <InventoryView
              products={products}
              settings={settings}
              selectedProductId={selectedProductId}
              onSelectProduct={setSelectedProductId}
              onAddProduct={() => setProductModal({ open: true, mode: 'create' })}
              onEditProduct={(product) =>
                setProductModal({ open: true, mode: 'edit', product })
              }
              onDeleteProduct={handleDeleteProduct}
              onAddBatch={(product) =>
                setBatchModal({ open: true, mode: 'create', product })
              }
              onEditBatch={(product, batch) =>
                setBatchModal({ open: true, mode: 'edit', product, batch })
              }
              onDeleteBatch={(batch) => handleDeleteBatchById(batch.id)}
              onAdjustBatchQty={handleAdjustBatchQty}
              onPullBatch={(batch, productName) =>
                handlePullBatchById(batch.id, productName)
              }
            />
          ) : section === 'scan' ? (
            <ScanWorkspaceView
              mode={scanMode}
              onModeChange={setScanMode}
              products={products}
              settings={settings}
              rgPolicyMeta={rgPolicyMeta}
              rgPolicyEntries={rgPolicyEntries}
              onInspectProduct={handleInspectProduct}
              onOpenAddProductWithPrefill={(prefill) =>
                setProductModal({ open: true, mode: 'create', prefill })
              }
              onPullBatch={handlePullBatchById}
              onUploadRgPolicy={handleUploadRgPolicy}
              onResetRgPolicy={handleResetRgPolicy}
              onAutoAddReceiptRow={handleAutoAddReceiptRow}
            />
          ) : (
            <AlertsView
              summary={dashboardSummary}
              onPullBatch={(ev) => handlePullBatchById(ev.batch.id, ev.product.name)}
              onDeleteBatch={handleDeleteBatchById}
              onInspectProduct={handleInspectProduct}
            />
          )}
        </main>
      </div>

      {/* Modals */}
      {productModal.open && (
        <ProductFormModal
          mode={productModal.mode}
          product={productModal.product}
          prefill={productModal.prefill}
          settings={settings}
          rgPolicyMeta={rgPolicyMeta}
          rgPolicyEntries={rgPolicyEntries}
          onClose={() => setProductModal({ open: false, mode: 'create' })}
          onSubmit={handleSaveProduct}
        />
      )}

      {batchModal.open && batchModal.product && (
        <BatchFormModal
          mode={batchModal.mode}
          product={batchModal.product}
          batch={batchModal.batch}
          settings={settings}
          onClose={() => setBatchModal({ open: false, mode: 'create' })}
          onSubmit={handleSaveBatch}
        />
      )}

      {settingsModalOpen && (
        <StoreSettingsModal
          settings={settings}
          onClose={() => setSettingsModalOpen(false)}
          onSave={handleSaveSettings}
        />
      )}

      {/* Windows Native-Style Glassmorphic Toast Stack */}
      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
