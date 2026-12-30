import { useMemo, useState } from 'react';
import {
  Archive,
  CalendarClock,
  Edit3,
  Lock,
  Minus,
  Package,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import type { Batch, Product, ProductCategory, StoreSettings } from '../types.ts';
import {
  evaluateProduct,
  formatCountdownLabel,
  formatDisplayDate,
  getLocalTodayIso,
} from '../utils/dateAndStatus.ts';
import { getStatusColorClasses, StatusLabel } from './StatusText.tsx';

type StatusFilter = 'All' | 'Expired/Out' | 'Expiring Soon' | 'Low Stock' | 'In Stock' | 'Pulled';
type CategoryFilter = 'All' | ProductCategory;

interface InventoryViewProps {
  products: Product[];
  settings: StoreSettings;
  selectedProductId: string | null;
  onSelectProduct: (id: string | null) => void;
  onAddProduct: () => void;
  onEditProduct: (product: Product) => void;
  onDeleteProduct: (product: Product) => Promise<void>;
  onAddBatch: (product: Product) => void;
  onEditBatch: (product: Product, batch: Batch) => void;
  onDeleteBatch: (batch: Batch) => Promise<void>;
  onAdjustBatchQty: (batch: Batch, delta: number) => Promise<void>;
  onPullBatch: (batch: Batch, productName: string) => Promise<void>;
}

const STATUS_FILTERS: StatusFilter[] = [
  'All',
  'Expired/Out',
  'Expiring Soon',
  'Low Stock',
  'In Stock',
  'Pulled',
];

const CATEGORY_FILTERS: CategoryFilter[] = ['All', 'Pharma', 'Non-Pharma'];

export function InventoryView({
  products,
  settings,
  selectedProductId,
  onSelectProduct,
  onAddProduct,
  onEditProduct,
  onDeleteProduct,
  onAddBatch,
  onEditBatch,
  onDeleteBatch,
  onAdjustBatchQty,
  onPullBatch,
}: InventoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('All');
  const [categoryFilter, setCategoryFilter] = useState<CategoryFilter>('All');
  const [confirmDeleteProductId, setConfirmDeleteProductId] = useState<string | null>(null);
  const [busyBatchId, setBusyBatchId] = useState<string | null>(null);

  const todayIso = getLocalTodayIso();

  const evaluatedProducts = useMemo(() => {
    return products.map((p) => evaluateProduct(p, settings, todayIso));
  }, [products, settings, todayIso]);

  const filteredProducts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return evaluatedProducts.filter((ev) => {
      if (categoryFilter !== 'All' && ev.product.category !== categoryFilter) {
        return false;
      }

      if (statusFilter !== 'All') {
        const states = ev.evaluations.map((b) => b.state);
        if (statusFilter === 'Expired/Out') {
          if (!states.includes('Expired') && !states.includes('Sold Out') && ev.primaryState !== 'Sold Out') {
            return false;
          }
        } else if (statusFilter === 'Expiring Soon') {
          if (!states.includes('Expiring Soon') && !states.includes('Pull-Out Due')) {
            return false;
          }
        } else if (statusFilter === 'Low Stock') {
          if (!ev.evaluations.some((b) => b.isLowStock)) return false;
        } else if (statusFilter === 'In Stock') {
          if (!states.includes('In Stock')) return false;
        } else if (statusFilter === 'Pulled') {
          if (!states.includes('Pulled')) return false;
        }
      }

      if (!q) return true;
      const p = ev.product;
      const batchMatch = p.batches.some((b) => b.batchNumber.toLowerCase().includes(q));
      return (
        p.name.toLowerCase().includes(q) ||
        p.sku.toLowerCase().includes(q) ||
        p.barcode.toLowerCase().includes(q) ||
        p.brand.toLowerCase().includes(q) ||
        p.supplier.toLowerCase().includes(q) ||
        batchMatch
      );
    });
  }, [evaluatedProducts, searchQuery, statusFilter, categoryFilter]);

  const activeSelection = useMemo(() => {
    if (selectedProductId) {
      const exact = evaluatedProducts.find((e) => e.product.id === selectedProductId);
      if (exact) return exact;
    }
    return filteredProducts[0] ?? null;
  }, [selectedProductId, evaluatedProducts, filteredProducts]);

  async function handleStepQty(batch: Batch, delta: number) {
    setBusyBatchId(batch.id);
    try {
      await onAdjustBatchQty(batch, delta);
    } finally {
      setBusyBatchId(null);
    }
  }

  async function handlePull(batch: Batch, productName: string) {
    setBusyBatchId(batch.id);
    try {
      await onPullBatch(batch, productName);
    } finally {
      setBusyBatchId(null);
    }
  }

  return (
    <div className="space-y-5">
      {/* Search + Filters Bar */}
      <section className="glass-surface rounded-2xl p-4 space-y-3.5">
        <div className="flex flex-col md:flex-row md:items-center gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              aria-label="Search inventory"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by product name, SKU, barcode, brand, supplier, or batch #…"
              className="glass-input !pl-10"
            />
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div
              role="group"
              aria-label="Category filter"
              className="flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80"
            >
              {CATEGORY_FILTERS.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                    categoryFilter === cat
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={onAddProduct}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Product
            </button>
          </div>
        </div>

        {/* Status Filter Segmented Controls */}
        <div
          role="group"
          aria-label="Status filter"
          className="flex flex-wrap items-center gap-1.5 pt-2.5 border-t border-slate-200/75 dark:border-slate-800/75"
        >
          {STATUS_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                statusFilter === st
                  ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                  : 'text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {st}
            </button>
          ))}
          <span className="ml-auto text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {filteredProducts.length} of {products.length} products
          </span>
        </div>
      </section>

      {/* Master-Detail Split Layout */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Left: Inventory List */}
        <section className="xl:col-span-5 glass-surface rounded-2xl overflow-hidden">
          {filteredProducts.length === 0 ? (
            <div className="p-10 text-center space-y-3">
              <Package className="w-8 h-8 text-slate-400 mx-auto" />
              <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                No products match your filters
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Clear the search bar or add a new item to start tracking expiration dates.
              </p>
              <button
                type="button"
                onClick={onAddProduct}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Product
              </button>
            </div>
          ) : (
            <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-[calc(100vh-260px)] overflow-y-auto">
              {filteredProducts.map((ev) => {
                const isSelected = activeSelection?.product.id === ev.product.id;
                return (
                  <li key={ev.product.id}>
                    <button
                      type="button"
                      onClick={() => onSelectProduct(ev.product.id)}
                      className={`w-full text-left px-4 py-3.5 transition-colors flex items-start justify-between gap-3 ${
                        isSelected
                          ? 'bg-sky-50/90 dark:bg-sky-950/35'
                          : 'hover:bg-white/60 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {ev.product.name}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-1">
                          <StatusLabel state={ev.primaryState} />
                          <span aria-hidden="true">·</span>
                          <span>{ev.product.category}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{ev.product.sku}</span>
                        </div>
                        {ev.nearestBatch && (
                          <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-1">
                            Next Exp: {formatDisplayDate(ev.nearestBatch.batch.expirationDate)} · Pull-Out:{' '}
                            {formatDisplayDate(ev.nearestBatch.pullOutDate)}
                          </p>
                        )}
                      </div>

                      <div className="text-right shrink-0">
                        <p className="text-base font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100">
                          {ev.totalActiveUnits}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {ev.evaluations.length} {ev.evaluations.length === 1 ? 'batch' : 'batches'}
                        </p>
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Right: Product Detail View */}
        <section className="xl:col-span-7 glass-surface rounded-2xl overflow-hidden">
          {!activeSelection ? (
            <div className="p-12 text-center text-sm text-slate-500 dark:text-slate-400">
              Select a product from the list to inspect its batches and pull-out schedule.
            </div>
          ) : (
            <div>
              {/* Product Metadata Header */}
              <div className="p-6 border-b border-slate-200/75 dark:border-slate-800/75 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <StatusLabel state={activeSelection.primaryState} />
                      <span aria-hidden="true">·</span>
                      <span>{activeSelection.product.category}</span>
                      {activeSelection.product.brand && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{activeSelection.product.brand}</span>
                        </>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-slate-900 dark:text-slate-100 mt-1 text-balance">
                      {activeSelection.product.name}
                    </h2>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onEditProduct(activeSelection.product)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <Edit3 className="w-3.5 h-3.5" />
                      Edit Product
                    </button>

                    {confirmDeleteProductId === activeSelection.product.id ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={async () => {
                            await onDeleteProduct(activeSelection.product);
                            setConfirmDeleteProductId(null);
                          }}
                          className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-red-600 text-white hover:bg-red-700 transition-colors whitespace-nowrap"
                        >
                          Confirm Delete
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteProductId(null)}
                          className="px-2.5 py-1.5 text-xs rounded-lg text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800/70"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteProductId(activeSelection.product.id)}
                        aria-label={`Delete product ${activeSelection.product.name}`}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors whitespace-nowrap"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete
                      </button>
                    )}
                  </div>
                </div>

                {/* Metadata Grid (NO monetary values anywhere) */}
                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-3 border-t border-slate-200/70 dark:border-slate-800/70 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">SKU</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {activeSelection.product.sku}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Barcode (UPC/EAN)</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5 break-all">
                      {activeSelection.product.barcode || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Supplier</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5 truncate">
                      {activeSelection.product.supplier || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Active Units</dt>
                    <dd className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                      {activeSelection.totalActiveUnits} units
                    </dd>
                  </div>
                </dl>

                {activeSelection.product.notes && (
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed pt-1">
                    {activeSelection.product.notes}
                  </p>
                )}
              </div>

              {/* Batches List */}
              <div className="px-6 py-4 flex items-center justify-between gap-3 border-b border-slate-200/70 dark:border-slate-800/70">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Tracked Batches ({activeSelection.evaluations.length})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Sorted by earliest expiration date. Adjust shelf stock or pull expiring lots.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onAddBatch(activeSelection.product)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Batch
                </button>
              </div>

              {activeSelection.evaluations.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                  No batches recorded yet for this product.
                </div>
              ) : (
                <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                  {activeSelection.evaluations.map((ev) => {
                    const isLocked = ev.batch.status === 'Pulled';
                    const colors = getStatusColorClasses(ev.state);
                    const isBusy = busyBatchId === ev.batch.id;

                    return (
                      <li key={ev.batch.id} className="px-6 py-4 space-y-3">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                              <StatusLabel state={ev.state} />
                              <span aria-hidden="true" className="text-slate-400">·</span>
                              <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                                {ev.batch.batchNumber ? `Batch ${ev.batch.batchNumber}` : 'No Batch #'}
                              </span>
                              {ev.batch.locationNote && (
                                <>
                                  <span aria-hidden="true" className="text-slate-400">·</span>
                                  <span className="text-slate-600 dark:text-slate-300">
                                    {ev.batch.locationNote}
                                  </span>
                                </>
                              )}
                            </div>

                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-mono text-slate-600 dark:text-slate-300">
                              <span>
                                Exp: <strong>{formatDisplayDate(ev.batch.expirationDate)}</strong> ({formatCountdownLabel(ev.daysUntilExpiry)})
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <CalendarClock className="w-3.5 h-3.5 text-slate-400" />
                                Pull-Out: <strong>{formatDisplayDate(ev.pullOutDate)}</strong> ({ev.batch.pullOutLeadDays}d lead)
                              </span>
                            </div>

                            {isLocked && (
                              <p className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 pt-0.5">
                                <Lock className="w-3.5 h-3.5 shrink-0" />
                                <span>
                                  {ev.batch.pulledNote || `Quarantined on ${ev.batch.pulledAt || '—'}`}
                                </span>
                              </p>
                            )}
                          </div>

                          {/* Quantity Stepper + Actions */}
                          <div className="flex flex-wrap items-center gap-2 shrink-0">
                            <div className="inline-flex items-center rounded-lg border border-slate-300/80 dark:border-slate-700/80 bg-white/80 dark:bg-slate-950/70">
                              <button
                                type="button"
                                disabled={isLocked || isBusy || ev.batch.quantity <= 0}
                                onClick={() => handleStepQty(ev.batch, -1)}
                                aria-label={`Decrease quantity for batch ${ev.batch.batchNumber || 'No Batch'}`}
                                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-l-lg transition-colors"
                              >
                                <Minus className="w-3.5 h-3.5" />
                              </button>
                              <span
                                data-testid={`batch-qty-${ev.batch.id}`}
                                className="px-3 text-xs font-mono font-bold tabular-nums text-slate-900 dark:text-slate-100 min-w-[3.5rem] text-center"
                              >
                                {ev.batch.quantity} u
                              </span>
                              <button
                                type="button"
                                disabled={isLocked || isBusy}
                                onClick={() => handleStepQty(ev.batch, 1)}
                                aria-label={`Increase quantity for batch ${ev.batch.batchNumber || 'No Batch'}`}
                                className="p-1.5 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 rounded-r-lg transition-colors"
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>

                            {!isLocked && (
                              <button
                                type="button"
                                disabled={isBusy}
                                onClick={() => handlePull(ev.batch, activeSelection.product.name)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-orange-300 dark:border-orange-800/80 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/40 disabled:opacity-50 transition-colors whitespace-nowrap"
                              >
                                <Archive className="w-3.5 h-3.5" />
                                Pull from Shelf
                              </button>
                            )}

                            <button
                              type="button"
                              onClick={() => onEditBatch(activeSelection.product, ev.batch)}
                              aria-label={`Edit batch ${ev.batch.batchNumber || 'No Batch'}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>

                            <button
                              type="button"
                              onClick={() => onDeleteBatch(ev.batch)}
                              aria-label={`Delete batch ${ev.batch.batchNumber || 'No Batch'}`}
                              className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="h-1 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                          <div
                            className={`h-full rounded-full ${colors.bar}`}
                            style={{ width: `${ev.progressPercent}%` }}
                          />
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
