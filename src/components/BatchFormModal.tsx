import { useMemo, useRef, useState } from 'react';
import { CalendarClock, Camera, Loader2, Upload, X } from 'lucide-react';
import type { Batch, BatchRecordStatus, Product, StoreSettings } from '../types.ts';
import { api } from '../api.ts';
import {
  calculatePullOutDate,
  daysBetweenIso,
  formatCountdownLabel,
  formatDisplayDate,
  getLocalTodayIso,
  isValidIsoDate,
} from '../utils/dateAndStatus.ts';
import { WebcamBarcodeModal } from './WebcamBarcodeModal.tsx';

interface BatchFormModalProps {
  mode: 'create' | 'edit';
  product: Product;
  batch?: Batch;
  settings: StoreSettings;
  defaultLeadDays?: number;
  onClose: () => void;
  onSubmit: (payload: {
    batchId?: string;
    productId: string;
    batchNumber: string;
    quantity: number;
    expirationDate: string;
    pullOutLeadDays: number;
    status: BatchRecordStatus;
    locationNote: string;
  }) => Promise<void>;
}

const LEAD_PRESETS = [30, 60, 90, 120, 150];

export function BatchFormModal({
  mode,
  product,
  batch,
  settings,
  defaultLeadDays,
  onClose,
  onSubmit,
}: BatchFormModalProps) {
  const [batchNumber, setBatchNumber] = useState(batch?.batchNumber ?? '');
  const [quantity, setQuantity] = useState<number>(batch?.quantity ?? 12);
  const [expirationDate, setExpirationDate] = useState(batch?.expirationDate ?? '');
  const [pullOutLeadDays, setPullOutLeadDays] = useState<number>(
    batch?.pullOutLeadDays ?? defaultLeadDays ?? settings.defaultPullOutLeadDays
  );
  const [status, setStatus] = useState<BatchRecordStatus>(batch?.status ?? 'Active');
  const [locationNote, setLocationNote] = useState(batch?.locationNote ?? '');
  const [webcamOpen, setWebcamOpen] = useState(false);
  const [scanningPackaging, setScanningPackaging] = useState(false);
  const [scanNote, setScanNote] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const todayIso = getLocalTodayIso();
  const pullOutPreview = useMemo(() => {
    if (!isValidIsoDate(expirationDate)) return null;
    const pullOutDate = calculatePullOutDate(expirationDate, pullOutLeadDays);
    return {
      pullOutDate,
      daysUntilPullOut: daysBetweenIso(todayIso, pullOutDate),
    };
  }, [expirationDate, pullOutLeadDays, todayIso]);

  async function processPackagingImage(base64: string, mimeType: string) {
    setScanningPackaging(true);
    setScanNote(null);
    setError(null);
    try {
      const res = await api.scanPackagingImage(base64, mimeType);
      if (res.expirationDate) setExpirationDate(res.expirationDate);
      if (res.batchNumber) setBatchNumber(res.batchNumber);
      if (!res.expirationDate && !res.batchNumber) {
        setScanNote('Could not detect an expiration date or batch number in the photo.');
      } else {
        setScanNote(
          `Detected ${res.expirationDate ? `Expiry ${res.expirationDate}` : 'no expiry'}${res.batchNumber ? ` · Batch ${res.batchNumber}` : ''}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Packaging scan failed.');
    } finally {
      setScanningPackaging(false);
    }
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      processPackagingImage(base64, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!isValidIsoDate(expirationDate)) {
      setError('Please enter a valid Expiration Date.');
      return;
    }
    setSaving(true);
    try {
      await onSubmit({
        batchId: batch?.id,
        productId: product.id,
        batchNumber: batchNumber.trim(),
        quantity: Math.max(0, Math.round(quantity)),
        expirationDate,
        pullOutLeadDays: Math.max(0, Math.min(365, Math.round(pullOutLeadDays))),
        status,
        locationNote: locationNote.trim(),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save batch.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'create' ? `Add Batch for ${product.name}` : 'Edit Batch'}
        className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-4"
      >
        <div className="glass-modal rounded-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80">
            <div className="min-w-0 pr-3">
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {mode === 'create' ? 'Add Batch' : 'Edit Batch'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate mt-0.5">
                {product.name} · <span className="font-mono">{product.sku}</span>
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close batch dialog"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-4">
            {error && (
              <div className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-600 dark:text-slate-400">
                Read Expiry & Batch # from packaging photo:
              </span>
              <div className="flex items-center gap-1.5">
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={handleFileChange}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={scanningPackaging}
                  onClick={() => setWebcamOpen(true)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Camera
                </button>
                <button
                  type="button"
                  disabled={scanningPackaging}
                  onClick={() => fileInputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  {scanningPackaging ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  Upload
                </button>
              </div>
            </div>

            {scanNote && (
              <p className="text-xs text-sky-700 dark:text-sky-300 bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200/70 dark:border-sky-800/60 rounded-lg px-3 py-2">
                {scanNote}
              </p>
            )}

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="batch-form-lot"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Lot / Batch # (Optional)
                </label>
                <input
                  id="batch-form-lot"
                  type="text"
                  value={batchNumber}
                  onChange={(e) => setBatchNumber(e.target.value)}
                  placeholder="Optional"
                  className="glass-input font-mono"
                />
              </div>

              <div>
                <label
                  htmlFor="batch-form-qty"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Quantity (Units) <span className="text-red-500">*</span>
                </label>
                <input
                  id="batch-form-qty"
                  type="number"
                  min={0}
                  required
                  value={quantity}
                  onChange={(e) => setQuantity(Math.max(0, Number(e.target.value) || 0))}
                  className="glass-input font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="batch-form-expiry"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Expiration Date <span className="text-red-500">*</span>
                </label>
                <input
                  id="batch-form-expiry"
                  type="date"
                  required
                  value={expirationDate}
                  onChange={(e) => setExpirationDate(e.target.value)}
                  className="glass-input font-mono"
                />
              </div>

              <div>
                <label
                  htmlFor="batch-form-status"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Batch Status
                </label>
                <select
                  id="batch-form-status"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as BatchRecordStatus)}
                  className="glass-input"
                >
                  <option value="Active">Active</option>
                  <option value="Sold Out">Sold Out</option>
                  <option value="Pulled">Pulled / Quarantined</option>
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="batch-form-lead"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Pull-Out Alert Lead Time (days before expiry)
              </label>
              <input
                id="batch-form-lead"
                type="number"
                min={0}
                max={365}
                value={pullOutLeadDays}
                onChange={(e) =>
                  setPullOutLeadDays(Math.max(0, Math.min(365, Number(e.target.value) || 0)))
                }
                className="glass-input font-mono"
              />
              <div className="flex flex-wrap gap-1.5 mt-2">
                {LEAD_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setPullOutLeadDays(preset)}
                    className={`px-2.5 py-1 text-xs font-mono rounded-md border transition-colors ${
                      pullOutLeadDays === preset
                        ? 'bg-sky-600 text-white border-sky-600'
                        : 'bg-white/70 dark:bg-slate-800/70 text-slate-700 dark:text-slate-300 border-slate-300/80 dark:border-slate-700 hover:border-sky-500'
                    }`}
                  >
                    {preset}d
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label
                htmlFor="batch-form-location"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Shelf / Aisle Location Note (Optional)
              </label>
              <input
                id="batch-form-location"
                type="text"
                value={locationNote}
                onChange={(e) => setLocationNote(e.target.value)}
                placeholder="e.g. OTC Aisle 2 · Shelf 4"
                className="glass-input"
              />
            </div>

            {/* Live Pull-Out Date Preview */}
            <div className="rounded-xl bg-slate-100/85 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-4 py-3 flex items-center gap-3">
              <CalendarClock className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
              <div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Live Pull-Out Date Preview
                </p>
                {pullOutPreview ? (
                  <p className="text-sm font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {formatDisplayDate(pullOutPreview.pullOutDate)}{' '}
                    <span className="font-sans text-xs font-normal text-slate-500 dark:text-slate-400">
                      ({formatCountdownLabel(pullOutPreview.daysUntilPullOut)})
                    </span>
                  </p>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    Pick an Expiration Date above to preview pull-out schedule.
                  </p>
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
                disabled={saving}
                className="px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition-colors"
              >
                {saving ? 'Saving…' : mode === 'create' ? 'Add Batch' : 'Update Batch'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {webcamOpen && (
        <WebcamBarcodeModal
          mode="photo"
          title="Scan Packaging Expiry & Batch #"
          subtitle="Point the webcam at the EXP date and optional Lot/Batch text."
          onClose={() => setWebcamOpen(false)}
          onPhotoCaptured={(b64, mime) => {
            setWebcamOpen(false);
            processPackagingImage(b64, mime);
          }}
        />
      )}
    </>
  );
}
