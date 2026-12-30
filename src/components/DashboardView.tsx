import {
  AlertOctagon,
  Archive,
  BellRing,
  CalendarClock,
  CheckCircle2,
  Clock,
  PackageMinus,
  Plus,
  ScanBarcode,
  Table2,
  Timer,
} from 'lucide-react';
import type { BatchEvaluation, StoreSettings } from '../types.ts';
import type { DashboardSummary } from '../utils/dateAndStatus.ts';
import { formatCountdownLabel, formatDisplayDate } from '../utils/dateAndStatus.ts';
import { getStatusColorClasses, StatusLabel } from './StatusText.tsx';

interface DashboardViewProps {
  summary: DashboardSummary;
  settings: StoreSettings;
  pullingBatchId: string | null;
  onQuickScanBarcode: () => void;
  onQuickAutoAddTable: () => void;
  onQuickAddProduct: () => void;
  onTestNotification: () => void;
  onPullBatch: (evaluation: BatchEvaluation) => Promise<void>;
  onInspectProduct: (productId: string) => void;
}

export function DashboardView({
  summary,
  settings,
  pullingBatchId,
  onQuickScanBarcode,
  onQuickAutoAddTable,
  onQuickAddProduct,
  onTestNotification,
  onPullBatch,
  onInspectProduct,
}: DashboardViewProps) {
  const kpis = [
    {
      label: 'Pull-Out Due',
      value: summary.counts.pullOutDue,
      accent: 'text-orange-600 dark:text-orange-400',
      icon: Timer,
    },
    {
      label: 'Expired',
      value: summary.counts.expired,
      accent: 'text-red-600 dark:text-red-400',
      icon: AlertOctagon,
    },
    {
      label: 'Expiring Soon',
      value: summary.counts.expiringSoon,
      accent: 'text-amber-600 dark:text-amber-400',
      icon: Clock,
    },
    {
      label: 'Low Stock',
      value: summary.counts.lowStock,
      accent: 'text-yellow-700 dark:text-yellow-400',
      icon: PackageMinus,
    },
    {
      label: 'In Stock',
      value: summary.counts.inStock,
      accent: 'text-emerald-700 dark:text-emerald-400',
      icon: CheckCircle2,
    },
    {
      label: 'Pulled',
      value: summary.counts.pulled,
      accent: 'text-slate-600 dark:text-slate-400',
      icon: Archive,
    },
  ];

  return (
    <div className="space-y-6">
      {/* Daily Expiration Summary Header + Quick Actions */}
      <section className="glass-surface rounded-2xl p-6 space-y-5">
        <div className="flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-50 text-balance">
              Daily Expiration Summary
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 mt-1">
              {settings.storeName} ·{' '}
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {summary.counts.totalProducts}
              </span>{' '}
              products ·{' '}
              <span className="font-mono tabular-nums text-slate-800 dark:text-slate-200">
                {summary.counts.totalActiveUnits}
              </span>{' '}
              active units
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={onQuickScanBarcode}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
            >
              <ScanBarcode className="w-4 h-4" />
              Scan Barcode
            </button>
            <button
              type="button"
              onClick={onQuickAutoAddTable}
              className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg bg-white/80 dark:bg-slate-800/80 border border-slate-300/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Table2 className="w-4 h-4 text-sky-600 dark:text-sky-400" />
              Auto-add When Table Criteria Met
            </button>
            <button
              type="button"
              onClick={onQuickAddProduct}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-white/80 dark:bg-slate-800/80 border border-slate-300/80 dark:border-slate-700/80 text-slate-800 dark:text-slate-100 hover:bg-white dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Add Product
            </button>
            <button
              type="button"
              onClick={onTestNotification}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0"
            >
              <BellRing className="w-3.5 h-3.5" />
              Test Notification
            </button>
          </div>
        </div>

        {/* 6-Metric Summary Strip separated by hairline dividers (no nested cards) */}
        <div
          data-testid="dashboard-summary-counts"
          className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-y-4 pt-4 border-t border-slate-200/80 dark:border-slate-800/80"
        >
          {kpis.map((item, idx) => {
            const Icon = item.icon;
            return (
              <div
                key={item.label}
                className={`px-3 ${
                  idx > 0 ? 'lg:border-l lg:border-slate-200/75 lg:dark:border-slate-800/75' : 'lg:pl-0'
                }`}
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Icon className={`w-3.5 h-3.5 ${item.accent}`} aria-hidden="true" />
                  <span className="truncate">{item.label}</span>
                </div>
                <p className={`text-2xl font-mono font-bold tabular-nums mt-1 ${item.accent}`}>
                  {item.value}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {item.value === 1 ? 'batch' : 'batches'}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Prioritized Alert Lists Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-6 items-start">
        <AlertSection
          title="Scheduled Pull-Out Due"
          subtitle="Reached RG return lead window — remove from shelves."
          items={summary.lists.pullOutDue}
          emptyText="No batches are currently due for scheduled pull-out."
          pullingBatchId={pullingBatchId}
          onPullBatch={onPullBatch}
          onInspectProduct={onInspectProduct}
        />

        <AlertSection
          title="Expired / Out of Stock"
          subtitle="Past expiration or zero units — pull expired stock immediately."
          items={summary.lists.expiredOrOut}
          emptyText="All active batches are within expiration dates and stocked."
          pullingBatchId={pullingBatchId}
          onPullBatch={onPullBatch}
          onInspectProduct={onInspectProduct}
        />

        <AlertSection
          title="Expiring Soon"
          subtitle={`Approaching pull-out or within ${settings.warningThresholdDays} days of expiration.`}
          items={summary.lists.expiringSoon}
          emptyText="No upcoming expiration warnings in the current window."
          pullingBatchId={pullingBatchId}
          onPullBatch={onPullBatch}
          onInspectProduct={onInspectProduct}
        />

        <AlertSection
          title="Low Stock"
          subtitle={`Active batches at or below ${settings.lowStockThreshold} units.`}
          items={summary.lists.lowStock}
          emptyText="All active batches are comfortably above the low-stock threshold."
          pullingBatchId={pullingBatchId}
          onPullBatch={onPullBatch}
          onInspectProduct={onInspectProduct}
        />
      </div>
    </div>
  );
}

interface AlertSectionProps {
  title: string;
  subtitle: string;
  items: BatchEvaluation[];
  emptyText: string;
  pullingBatchId: string | null;
  onPullBatch: (evaluation: BatchEvaluation) => Promise<void>;
  onInspectProduct: (productId: string) => void;
}

function AlertSection({
  title,
  subtitle,
  items,
  emptyText,
  pullingBatchId,
  onPullBatch,
  onInspectProduct,
}: AlertSectionProps) {
  return (
    <section className="glass-surface rounded-2xl overflow-hidden">
      <div className="px-5 py-4 border-b border-slate-200/75 dark:border-slate-800/75 flex items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{title}</h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">{subtitle}</p>
        </div>
        <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300 tabular-nums shrink-0">
          {items.length}
        </span>
      </div>

      {items.length === 0 ? (
        <div className="px-5 py-8 text-center">
          <p className="text-xs text-slate-500 dark:text-slate-400">{emptyText}</p>
        </div>
      ) : (
        <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {items.map((ev) => {
            const colors = getStatusColorClasses(ev.state);
            const canPull = ev.batch.status === 'Active';
            return (
              <li
                key={ev.batch.id}
                className="px-5 py-3.5 hover:bg-white/50 dark:hover:bg-slate-800/35 transition-colors space-y-2.5"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onInspectProduct(ev.product.id)}
                      className="text-left text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 transition-colors truncate block max-w-full"
                    >
                      {ev.product.name}
                    </button>
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                      <StatusLabel state={ev.state} />
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{ev.product.sku}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">
                        {ev.batch.batchNumber ? `Batch ${ev.batch.batchNumber}` : 'No Batch #'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
                        {ev.batch.quantity} {ev.batch.quantity === 1 ? 'unit' : 'units'}
                      </span>
                    </div>
                  </div>

                  {canPull && (
                    <button
                      type="button"
                      disabled={pullingBatchId === ev.batch.id}
                      onClick={() => onPullBatch(ev)}
                      aria-label={`Pull from Shelf ${ev.product.name}`}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300/90 dark:border-slate-700/90 bg-white/85 dark:bg-slate-900/80 text-slate-800 dark:text-slate-100 hover:border-orange-500 hover:text-orange-700 dark:hover:text-orange-300 disabled:opacity-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      {pullingBatchId === ev.batch.id ? 'Pulling…' : 'Pull from Shelf'}
                    </button>
                  )}
                </div>

                {/* Progress bar + Pull-Out & Expiration dates */}
                <div className="space-y-1.5">
                  <div className="h-1.5 w-full rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${colors.bar}`}
                      style={{ width: `${ev.progressPercent}%` }}
                    />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="inline-flex items-center gap-1 font-mono">
                      <CalendarClock className="w-3 h-3" aria-hidden="true" />
                      Pull-Out: {formatDisplayDate(ev.pullOutDate)} ({formatCountdownLabel(ev.daysUntilPullOut)})
                    </span>
                    <span className="font-mono">
                      Expires: {formatDisplayDate(ev.batch.expirationDate)} ({formatCountdownLabel(ev.daysUntilExpiry)})
                    </span>
                  </div>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
