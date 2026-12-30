import { useState } from 'react';
import { Archive, CalendarClock, Lock, Trash2 } from 'lucide-react';
import type { BatchEvaluation } from '../types.ts';
import type { DashboardSummary } from '../utils/dateAndStatus.ts';
import { formatCountdownLabel, formatDisplayDate } from '../utils/dateAndStatus.ts';
import { StatusLabel } from './StatusText.tsx';

type AlertGroupTab = 'all' | 'pull-out' | 'expired' | 'expiring' | 'low-stock' | 'pulled';

interface AlertsViewProps {
  summary: DashboardSummary;
  onPullBatch: (evaluation: BatchEvaluation) => Promise<void>;
  onDeleteBatch: (batchId: string) => Promise<void>;
  onInspectProduct: (productId: string) => void;
}

export function AlertsView({
  summary,
  onPullBatch,
  onDeleteBatch,
  onInspectProduct,
}: AlertsViewProps) {
  const [activeTab, setActiveTab] = useState<AlertGroupTab>('all');
  const [busyId, setBusyId] = useState<string | null>(null);

  const expiredOnly = summary.lists.expiredOrOut.filter((e) => e.state === 'Expired');

  const groups: Array<{
    key: Exclude<AlertGroupTab, 'all'>;
    title: string;
    items: BatchEvaluation[];
  }> = [
    { key: 'pull-out', title: 'Pull-Out Due', items: summary.lists.pullOutDue },
    { key: 'expired', title: 'Expired', items: expiredOnly },
    { key: 'expiring', title: 'Expiring Soon', items: summary.lists.expiringSoon },
    { key: 'low-stock', title: 'Low Stock', items: summary.lists.lowStock },
    { key: 'pulled', title: 'Pulled / Quarantined', items: summary.lists.pulled },
  ];

  const visibleGroups = activeTab === 'all' ? groups : groups.filter((g) => g.key === activeTab);

  return (
    <div className="space-y-6">
      <section className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Shelf Alerts</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Actionable batches grouped by pull-out urgency, expiration, stock level, and quarantine status.
          </p>
        </div>

        <div
          role="group"
          aria-label="Alert group filter"
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80"
        >
          {[
            { key: 'all' as const, label: 'All' },
            { key: 'pull-out' as const, label: `Pull-Out (${summary.lists.pullOutDue.length})` },
            { key: 'expired' as const, label: `Expired (${expiredOnly.length})` },
            { key: 'expiring' as const, label: `Soon (${summary.lists.expiringSoon.length})` },
            { key: 'low-stock' as const, label: `Low (${summary.lists.lowStock.length})` },
            { key: 'pulled' as const, label: `Pulled (${summary.lists.pulled.length})` },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                activeTab === tab.key
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </section>

      <div className="space-y-5">
        {visibleGroups.map((group) => (
          <section key={group.key} className="glass-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200/75 dark:border-slate-800/75 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {group.title}
              </h2>
              <span className="font-mono text-xs font-semibold tabular-nums text-slate-500 dark:text-slate-400">
                {group.items.length} {group.items.length === 1 ? 'batch' : 'batches'}
              </span>
            </div>

            {group.items.length === 0 ? (
              <p className="px-5 py-6 text-xs text-slate-500 dark:text-slate-400 text-center">
                No batches in {group.title}.
              </p>
            ) : (
              <ul className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
                {group.items.map((ev) => {
                  const isPulled = ev.batch.status === 'Pulled';
                  const isBusy = busyId === ev.batch.id;
                  return (
                    <li
                      key={`${group.key}-${ev.batch.id}`}
                      className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-white/55 dark:hover:bg-slate-800/35 transition-colors"
                    >
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            onClick={() => onInspectProduct(ev.product.id)}
                            className="text-sm font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 transition-colors text-left"
                          >
                            {ev.product.name}
                          </button>
                          <StatusLabel state={ev.state} />
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                          <span>{ev.product.sku}</span>
                          <span>{ev.product.category}</span>
                          <span>
                            {ev.batch.batchNumber ? `Batch ${ev.batch.batchNumber}` : 'No Batch #'}
                          </span>
                          <span className="tabular-nums text-slate-700 dark:text-slate-300 font-semibold">
                            {ev.batch.quantity} units
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="w-3 h-3" />
                            Pull-Out {formatDisplayDate(ev.pullOutDate)}
                          </span>
                          <span>
                            Exp {formatDisplayDate(ev.batch.expirationDate)} (
                            {formatCountdownLabel(ev.daysUntilExpiry)})
                          </span>
                        </div>

                        {isPulled && ev.batch.pulledNote && (
                          <p className="inline-flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400">
                            <Lock className="w-3 h-3" />
                            <span>{ev.batch.pulledNote}</span>
                          </p>
                        )}
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {!isPulled && (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={async () => {
                              setBusyId(ev.batch.id);
                              try {
                                await onPullBatch(ev);
                              } finally {
                                setBusyId(null);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-orange-300 dark:border-orange-800 text-orange-700 dark:text-orange-300 hover:bg-orange-50 dark:hover:bg-orange-950/40 disabled:opacity-50 transition-colors whitespace-nowrap"
                          >
                            <Archive className="w-3.5 h-3.5" />
                            Pull from Shelf
                          </button>
                        )}

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setBusyId(ev.batch.id);
                            try {
                              await onDeleteBatch(ev.batch.id);
                            } finally {
                              setBusyId(null);
                            }
                          }}
                          aria-label={`Delete batch ${ev.batch.batchNumber || 'No Batch'} of ${ev.product.name}`}
                          className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 disabled:opacity-50 transition-colors"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}
