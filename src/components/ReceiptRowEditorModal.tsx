import { useMemo, useState } from 'react';
import { CalendarClock, CheckCircle2, Search, X } from 'lucide-react';
import type { ReceiptRow, RgPolicyEntry } from '../types.ts';
import {
  calculatePullOutDate,
  formatDisplayDate,
  isValidIsoDate,
} from '../utils/dateAndStatus.ts';
import { matchRgPolicyForReceiptRow } from '../utils/rgPolicyParser.ts';

interface ReceiptRowEditorModalProps {
  row: ReceiptRow;
  rgPolicyEntries: RgPolicyEntry[];
  onClose: () => void;
  onSave: (updated: ReceiptRow) => void;
}

export function ReceiptRowEditorModal({
  row,
  rgPolicyEntries,
  onClose,
  onSave,
}: ReceiptRowEditorModalProps) {
  const [barcode, setBarcode] = useState(row.barcode);
  const [description, setDescription] = useState(row.description);
  const [quantity, setQuantity] = useState(row.quantity);
  const [batchNumber, setBatchNumber] = useState(row.batchNumber);
  const [expirationDate, setExpirationDate] = useState(row.expirationDate);
  const [matchedPolicy, setMatchedPolicy] = useState<RgPolicyEntry | null>(row.matchedPolicy);
  const [matchType, setMatchType] = useState<ReceiptRow['matchType']>(row.matchType);
  const [catalogQuery, setCatalogQuery] = useState('');

  const filteredCatalog = useMemo(() => {
    const q = catalogQuery.trim().toLowerCase();
    if (!q) return rgPolicyEntries.slice(0, 100);
    return rgPolicyEntries
      .filter(
        (e) =>
          e.description.toLowerCase().includes(q) ||
          e.sku.toLowerCase().includes(q) ||
          e.barcode.toLowerCase().includes(q) ||
          e.vendor.toLowerCase().includes(q)
      )
      .slice(0, 100);
  }, [catalogQuery, rgPolicyEntries]);

  function handleAutoRematch(nextBarcode: string, nextDesc: string) {
    const m = matchRgPolicyForReceiptRow(nextBarcode, nextDesc, rgPolicyEntries);
    if (m) {
      setMatchedPolicy(m.entry);
      setMatchType(m.matchType);
    }
  }

  function handleSelectPolicy(entry: RgPolicyEntry) {
    setMatchedPolicy(entry);
    setMatchType('manual');
    if (!barcode.trim() && entry.barcode) setBarcode(entry.barcode);
    if (!description.trim()) setDescription(entry.description);
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    onSave({
      ...row,
      barcode: barcode.trim(),
      description: description.trim(),
      quantity: Math.max(0, Math.round(Number(quantity) || 0)),
      batchNumber: batchNumber.trim(),
      expirationDate: expirationDate.trim(),
      matchedPolicy,
      matchType: matchedPolicy ? matchType : 'none',
    });
    onClose();
  }

  const computedPullOut =
    matchedPolicy && isValidIsoDate(expirationDate)
      ? calculatePullOutDate(expirationDate, matchedPolicy.pullOutDays)
      : null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Edit Delivery Receipt Row"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-4"
    >
      <div className="glass-modal rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Edit Receipt Line Item
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Link an RG Policy rule and confirm Expiration Date (Batch # is optional).
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close row editor"
            className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="row-edit-barcode"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                UPC / EAN (Barcode)
              </label>
              <input
                id="row-edit-barcode"
                type="text"
                value={barcode}
                onChange={(e) => {
                  setBarcode(e.target.value);
                  handleAutoRematch(e.target.value, description);
                }}
                placeholder="e.g. 04800112233445"
                className="glass-input font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="row-edit-qty"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Quantity (Units)
              </label>
              <input
                id="row-edit-qty"
                type="number"
                min={0}
                value={quantity}
                onChange={(e) => setQuantity(Math.max(0, Number(e.target.value) || 0))}
                className="glass-input font-mono"
              />
            </div>

            <div className="sm:col-span-2">
              <label
                htmlFor="row-edit-desc"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Description
              </label>
              <input
                id="row-edit-desc"
                type="text"
                value={description}
                onChange={(e) => {
                  setDescription(e.target.value);
                  handleAutoRematch(barcode, e.target.value);
                }}
                placeholder="Product description from delivery receipt"
                className="glass-input"
              />
            </div>

            <div>
              <label
                htmlFor="row-edit-batch"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Batch / Lot # (Optional)
              </label>
              <input
                id="row-edit-batch"
                type="text"
                value={batchNumber}
                onChange={(e) => setBatchNumber(e.target.value)}
                placeholder="Leave blank if none"
                className="glass-input font-mono"
              />
            </div>

            <div>
              <label
                htmlFor="row-edit-expiry"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Expiration Date
              </label>
              <input
                id="row-edit-expiry"
                type="date"
                value={expirationDate}
                onChange={(e) => setExpirationDate(e.target.value)}
                className="glass-input font-mono"
              />
            </div>
          </div>

          {matchedPolicy && (
            <div className="rounded-xl bg-emerald-50/85 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex items-center justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                <div className="min-w-0 text-xs">
                  <p className="font-semibold text-emerald-900 dark:text-emerald-200 truncate">
                    Matched RG Policy: {matchedPolicy.description}
                  </p>
                  <p className="text-emerald-700 dark:text-emerald-300/90 font-mono mt-0.5">
                    SKU {matchedPolicy.sku} · {matchedPolicy.pullOutDays}d rule ({matchedPolicy.returnPolicyText})
                  </p>
                </div>
              </div>
              {computedPullOut && (
                <div className="text-right shrink-0">
                  <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300">
                    <CalendarClock className="w-3.5 h-3.5" />
                    Pull-Out
                  </span>
                  <p className="text-xs font-mono font-semibold text-emerald-900 dark:text-emerald-100">
                    {formatDisplayDate(computedPullOut)}
                  </p>
                </div>
              )}
            </div>
          )}

          {/* Live RG Policy Catalog Search & Browse */}
          <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                Search / Browse RG Policy Catalog ({rgPolicyEntries.length} items)
              </span>
              {matchedPolicy && (
                <button
                  type="button"
                  onClick={() => {
                    setMatchedPolicy(null);
                    setMatchType('none');
                  }}
                  className="text-xs text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                >
                  Clear Match
                </button>
              )}
            </div>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                aria-label="Search RG Policy catalog"
                value={catalogQuery}
                onChange={(e) => setCatalogQuery(e.target.value)}
                placeholder="Filter by product description, SKU, barcode, or vendor…"
                className="glass-input !pl-9 text-xs"
              />
            </div>

            <div className="max-h-48 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white/50 dark:bg-slate-950/40">
              {filteredCatalog.length === 0 ? (
                <p className="p-3 text-xs text-slate-500 text-center">
                  No RG Policy entries match "{catalogQuery}".
                </p>
              ) : (
                filteredCatalog.map((entry) => {
                  const selected = matchedPolicy?.id === entry.id;
                  return (
                    <button
                      key={entry.id}
                      type="button"
                      onClick={() => handleSelectPolicy(entry)}
                      className={`w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-sky-50/70 dark:hover:bg-sky-950/30 transition-colors ${
                        selected ? 'bg-emerald-50/80 dark:bg-emerald-950/30' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                          {entry.description}
                        </p>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                          {entry.barcode || 'No barcode'} · {entry.sku} · {entry.category}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p className="text-xs font-mono font-semibold text-sky-700 dark:text-sky-400">
                          {entry.pullOutDays}d prior
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                          {entry.returnPolicyText}
                        </p>
                      </div>
                    </button>
                  );
                })
              )}
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-200/80 dark:border-slate-800/80">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors"
            >
              Apply Row Changes
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
