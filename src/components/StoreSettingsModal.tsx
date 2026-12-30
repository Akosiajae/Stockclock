import { useState } from 'react';
import { Monitor, Moon, Save, Sun, X } from 'lucide-react';
import type { AppTheme, StoreSettings } from '../types.ts';

interface StoreSettingsModalProps {
  settings: StoreSettings;
  onClose: () => void;
  onSave: (next: StoreSettings) => Promise<void>;
}

export function StoreSettingsModal({ settings, onClose, onSave }: StoreSettingsModalProps) {
  const [form, setForm] = useState<StoreSettings>({ ...settings });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.storeName.trim()) {
      setError('Store name is required.');
      return;
    }
    if (form.warningThresholdDays < form.urgentThresholdDays) {
      setError('Warning threshold must be greater than or equal to the Urgent threshold.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(form);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  }

  const themes: Array<{ value: AppTheme; label: string; icon: typeof Sun }> = [
    { value: 'system', label: 'System', icon: Monitor },
    { value: 'light', label: 'Light', icon: Sun },
    { value: 'dark', label: 'Dark', icon: Moon },
  ];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Store Settings"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-4"
    >
      <div className="glass-modal rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 bg-white/85 dark:bg-slate-900/85 backdrop-blur-md">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Store Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Configure alert thresholds, pull-out defaults, desktop notifications, and theme.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Store Settings"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {error && (
            <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div>
            <label
              htmlFor="settings-store-name"
              className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
            >
              Store Name
            </label>
            <input
              id="settings-store-name"
              type="text"
              required
              value={form.storeName}
              onChange={(e) => setForm({ ...form, storeName: e.target.value })}
              className="glass-input"
              placeholder="e.g. StockClock Main Pharmacy — Branch 04"
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-urgent-days"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Urgent Threshold (days)
              </label>
              <input
                id="settings-urgent-days"
                type="number"
                min={1}
                max={180}
                value={form.urgentThresholdDays}
                onChange={(e) =>
                  setForm({ ...form, urgentThresholdDays: Number(e.target.value) || 1 })
                }
                className="glass-input font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="settings-warning-days"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Warning Threshold (days)
              </label>
              <input
                id="settings-warning-days"
                type="number"
                min={1}
                max={365}
                value={form.warningThresholdDays}
                onChange={(e) =>
                  setForm({ ...form, warningThresholdDays: Number(e.target.value) || 1 })
                }
                className="glass-input font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="settings-default-lead"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Default Pull-Out Lead (days)
              </label>
              <input
                id="settings-default-lead"
                type="number"
                min={0}
                max={365}
                value={form.defaultPullOutLeadDays}
                onChange={(e) =>
                  setForm({ ...form, defaultPullOutLeadDays: Number(e.target.value) || 0 })
                }
                className="glass-input font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="settings-low-stock"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Low Stock Alert (units)
              </label>
              <input
                id="settings-low-stock"
                type="number"
                min={1}
                max={9999}
                value={form.lowStockThreshold}
                onChange={(e) =>
                  setForm({ ...form, lowStockThreshold: Number(e.target.value) || 1 })
                }
                className="glass-input font-mono"
              />
            </div>
          </div>

          <div className="pt-2 border-t border-slate-200/75 dark:border-slate-800/75 space-y-3.5">
            <h3 className="text-xs font-semibold text-slate-800 dark:text-slate-200">
              Windows Desktop Notifications
            </h3>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Auto Pull-Out Notifications
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Notify when batches reach their scheduled pull-out or exact expiration day.
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.autoPullOutNotifications}
                onChange={(e) =>
                  setForm({ ...form, autoPullOutNotifications: e.target.checked })
                }
                className="w-4 h-4 accent-sky-600 rounded"
              />
            </label>

            <label className="flex items-center justify-between gap-3 cursor-pointer">
              <div>
                <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                  Daily Expiration Summary
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Deliver a morning briefing toast summarizing due and expired shelf batches.
                </p>
              </div>
              <input
                type="checkbox"
                checked={form.dailySummaryNotifications}
                onChange={(e) =>
                  setForm({ ...form, dailySummaryNotifications: e.target.checked })
                }
                className="w-4 h-4 accent-sky-600 rounded"
              />
            </label>

            {form.dailySummaryNotifications && (
              <div className="flex items-center justify-between gap-3 pl-0.5">
                <label
                  htmlFor="settings-summary-hour"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Daily Summary Hour
                </label>
                <select
                  id="settings-summary-hour"
                  value={form.dailySummaryHour}
                  onChange={(e) =>
                    setForm({ ...form, dailySummaryHour: Number(e.target.value) })
                  }
                  className="glass-input !w-36 font-mono text-xs"
                >
                  {Array.from({ length: 24 }, (_, hour) => (
                    <option key={hour} value={hour}>
                      {String(hour).padStart(2, '0')}:00
                    </option>
                  ))}
                </select>
              </div>
            )}
          </div>

          <div className="pt-2 border-t border-slate-200/75 dark:border-slate-800/75">
            <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200 mb-2">
              App Theme
            </span>
            <div className="grid grid-cols-3 gap-2 p-1 rounded-xl bg-slate-200/70 dark:bg-slate-800/80">
              {themes.map((t) => {
                const Icon = t.icon;
                const active = form.theme === t.value;
                return (
                  <button
                    key={t.value}
                    type="button"
                    onClick={() => setForm({ ...form, theme: t.value })}
                    className={`flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5" />
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200/75 dark:border-slate-800/75">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Saving…' : 'Save Settings'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
