import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  Camera,
  CheckCircle2,
  Loader2,
  ScanBarcode,
  Upload,
  X,
} from 'lucide-react';
import type {
  Product,
  ProductCategory,
  RgPolicyEntry,
  RgPolicyMeta,
  StoreSettings,
} from '../types.ts';
import { api } from '../api.ts';
import {
  calculatePullOutDate,
  daysBetweenIso,
  formatCountdownLabel,
  formatDisplayDate,
  getLocalTodayIso,
  isValidIsoDate,
} from '../utils/dateAndStatus.ts';
import { matchRgPolicyByBarcodeOrSku } from '../utils/rgPolicyParser.ts';
import { WebcamBarcodeModal } from './WebcamBarcodeModal.tsx';

export interface ProductFormPrefill {
  barcode?: string;
  name?: string;
  sku?: string;
  category?: ProductCategory;
  supplier?: string;
  notes?: string;
  pullOutLeadDays?: number;
}

interface ProductFormModalProps {
  mode: 'create' | 'edit';
  product?: Product;
  prefill?: ProductFormPrefill;
  settings: StoreSettings;
  rgPolicyMeta: RgPolicyMeta;
  rgPolicyEntries: RgPolicyEntry[];
  onClose: () => void;
  onSubmit: (payload: {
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
  }) => Promise<void>;
}

const LEAD_PRESETS = [30, 60, 90, 120, 150];

export function ProductFormModal({
  mode,
  product,
  prefill,
  settings,
  rgPolicyMeta,
  rgPolicyEntries,
  onClose,
  onSubmit,
}: ProductFormModalProps) {
  const [name, setName] = useState(product?.name ?? prefill?.name ?? '');
  const [barcode, setBarcode] = useState(product?.barcode ?? prefill?.barcode ?? '');
  const [sku, setSku] = useState(product?.sku ?? prefill?.sku ?? '');
  const [category, setCategory] = useState<ProductCategory>(
    product?.category ?? prefill?.category ?? 'Pharma'
  );
  const [brand, setBrand] = useState(product?.brand ?? '');
  const [supplier, setSupplier] = useState(product?.supplier ?? prefill?.supplier ?? '');
  const [notes, setNotes] = useState(product?.notes ?? prefill?.notes ?? '');

  // Initial batch state (create mode only — NO manufacturing date, optional batch #)
  const [batchNumber, setBatchNumber] = useState('');
  const [quantity, setQuantity] = useState<number>(12);
  const [expirationDate, setExpirationDate] = useState('');
  const [pullOutLeadDays, setPullOutLeadDays] = useState<number>(
    prefill?.pullOutLeadDays ?? settings.defaultPullOutLeadDays
  );
  const [locationNote, setLocationNote] = useState('');

  const [matchedPolicy, setMatchedPolicy] = useState<RgPolicyEntry | null>(null);
  const [webcamMode, setWebcamMode] = useState<'barcode' | 'photo' | null>(null);
  const [scanningPackaging, setScanningPackaging] = useState(false);
  const [packagingFeedback, setPackagingFeedback] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const lastAppliedCodeRef = useRef<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Automatic RG Policy Lookup whenever barcode is entered or scanned
  useEffect(() => {
    const trimmed = barcode.trim();
    if (!trimmed) {
      setMatchedPolicy(null);
      lastAppliedCodeRef.current = '';
      return;
    }

    const match = matchRgPolicyByBarcodeOrSku(trimmed, rgPolicyEntries);
    if (!match) {
      setMatchedPolicy(null);
      return;
    }

    setMatchedPolicy(match.entry);
    if (lastAppliedCodeRef.current !== `${trimmed}:${match.entry.id}`) {
      lastAppliedCodeRef.current = `${trimmed}:${match.entry.id}`;
      // Auto-fill Description & SKU always when matched via scan/entry
      setSku(match.entry.sku);
      setNotes((prev) =>
        prev.trim() && mode === 'edit'
          ? prev
          : `${match.entry.description}${match.entry.returnPolicyText ? ` · RG Policy: ${match.entry.returnPolicyText}` : ''}`
      );
      if (mode === 'create') {
        setName(match.entry.description);
        setCategory(match.entry.category);
        if (match.entry.vendor) setSupplier(match.entry.vendor);
        setPullOutLeadDays(match.entry.pullOutDays);
      }
    }
  }, [barcode, rgPolicyEntries, mode]);

  const todayIso = getLocalTodayIso();
  const pullOutPreview = useMemo(() => {
    if (!isValidIsoDate(expirationDate)) return null;
    const pullOutDate = calculatePullOutDate(expirationDate, pullOutLeadDays);
    return {
      pullOutDate,
      daysUntilPullOut: daysBetweenIso(todayIso, pullOutDate),
      daysUntilExpiry: daysBetweenIso(todayIso, expirationDate),
    };
  }, [expirationDate, pullOutLeadDays, todayIso]);

  async function processPackagingImage(base64: string, mimeType: string) {
    setScanningPackaging(true);
    setPackagingFeedback(null);
    setError(null);
    try {
      const res = await api.scanPackagingImage(base64, mimeType);
      if (res.expirationDate) {
        setExpirationDate(res.expirationDate);
      }
      if (res.batchNumber) {
        setBatchNumber(res.batchNumber);
      }
      if (!res.expirationDate && !res.batchNumber) {
        setPackagingFeedback('No expiration date or batch number was readable in that image. Please enter manually.');
      } else {
        setPackagingFeedback(
          `Extracted ${res.expirationDate ? `Expiry: ${res.expirationDate}` : 'no expiry'}${res.batchNumber ? ` · Batch: ${res.batchNumber}` : ''}.`
        );
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Packaging scan failed.');
    } finally {
      setScanningPackaging(false);
    }
  }

  function handlePackagingFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.split(',')[1] || '';
      processPackagingImage(base64, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);

    if (!name.trim()) {
      setError('Product Name is required.');
      return;
    }
    if (!sku.trim()) {
      setError('SKU is required.');
      return;
    }
    if (mode === 'create') {
      if (!isValidIsoDate(expirationDate)) {
        setError('Please select a valid Expiration Date for the initial batch.');
        return;
      }
      if (!Number.isFinite(quantity) || quantity < 0) {
        setError('Quantity must be 0 or greater.');
        return;
      }
    }

    setSaving(true);
    try {
      await onSubmit({
        id: product?.id,
        name: name.trim(),
        barcode: barcode.trim(),
        sku: sku.trim(),
        category,
        brand: brand.trim(),
        supplier: supplier.trim(),
        notes: notes.trim(),
        ...(mode === 'create'
          ? {
              initialBatch: {
                batchNumber: batchNumber.trim(),
                quantity: Math.max(0, Math.round(quantity)),
                expirationDate,
                pullOutLeadDays: Math.max(0, Math.min(365, Math.round(pullOutLeadDays))),
                locationNote: locationNote.trim(),
              },
            }
          : {}),
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={mode === 'create' ? 'Add Product' : `Edit ${product?.name}`}
        className="fixed inset-0 z-40 flex items-center justify-center bg-slate-950/55 backdrop-blur-sm p-4"
      >
        <div className="glass-modal rounded-2xl w-full max-w-2xl max-h-[92vh] overflow-y-auto">
          <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200/80 dark:border-slate-800/80 sticky top-0 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md z-10">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                {mode === 'create' ? 'Add Product' : 'Edit Product'}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Scan or type a barcode to auto-match RG Policy rules. Units & expiration schedules only.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close product form"
              className="p-2 rounded-lg text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800/60 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSubmit} className="p-6 space-y-5">
            {error && (
              <div
                role="alert"
                className="rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900/70 px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300"
              >
                {error}
              </div>
            )}

            {/* Barcode + Webcam Scan + Automatic RG Policy Match Banner */}
            <div className="space-y-2.5">
              <label
                htmlFor="product-barcode-input"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300"
              >
                Barcode (UPC / EAN / Code 128)
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="product-barcode-input"
                  type="text"
                  value={barcode}
                  onChange={(e) => setBarcode(e.target.value)}
                  onKeyDown={(e) => {
                    // Prevent accidental form submit from USB handheld scanner trailing Enter
                    if (e.key === 'Enter') {
                      e.preventDefault();
                    }
                  }}
                  placeholder="Scan with USB handheld or type barcode / SKU…"
                  className="glass-input font-mono"
                />
                <button
                  type="button"
                  onClick={() => setWebcamMode('barcode')}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
                >
                  <ScanBarcode className="w-4 h-4" />
                  Webcam Scan
                </button>
              </div>

              {matchedPolicy && (
                <div
                  role="status"
                  className="rounded-xl bg-emerald-50/90 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 px-4 py-3 flex items-start gap-3"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                  <div className="min-w-0 flex-1 text-xs">
                    <p className="font-semibold text-emerald-800 dark:text-emerald-300">
                      RG Policy Match · {rgPolicyMeta.filename}
                    </p>
                    <p className="text-emerald-700 dark:text-emerald-300/90 mt-0.5">
                      Auto-filled SKU <span className="font-mono font-semibold">{matchedPolicy.sku}</span>, Description, and{' '}
                      <span className="font-mono font-semibold">{matchedPolicy.pullOutDays}-day</span> pull-out rule ({matchedPolicy.returnPolicyText}).
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Product Metadata Grid (strictly NO brand/description camera scan button, NO prices) */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="sm:col-span-2">
                <label
                  htmlFor="product-name-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Product Name <span className="text-red-500">*</span>
                </label>
                <input
                  id="product-name-input"
                  type="text"
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Metformin HCl 500mg Tablet 100s"
                  className="glass-input"
                />
              </div>

              <div>
                <label
                  htmlFor="product-sku-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  SKU <span className="text-red-500">*</span>
                </label>
                <input
                  id="product-sku-input"
                  type="text"
                  required
                  value={sku}
                  onChange={(e) => setSku(e.target.value)}
                  placeholder="e.g. PH-METF-500"
                  className="glass-input font-mono"
                />
              </div>

              <div>
                <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                  Category <span className="text-red-500">*</span>
                </span>
                <div className="grid grid-cols-2 gap-1.5 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
                  {(['Pharma', 'Non-Pharma'] as const).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setCategory(cat)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                        category === cat
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label
                  htmlFor="product-brand-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Brand
                </label>
                <input
                  id="product-brand-input"
                  type="text"
                  value={brand}
                  onChange={(e) => setBrand(e.target.value)}
                  placeholder="e.g. MedCore"
                  className="glass-input"
                />
              </div>

              <div>
                <label
                  htmlFor="product-supplier-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Supplier
                </label>
                <input
                  id="product-supplier-input"
                  type="text"
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  placeholder="e.g. Metro Pharma Distributors"
                  className="glass-input"
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="product-notes-input"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Description & Storage Notes
                </label>
                <textarea
                  id="product-notes-input"
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Storage temperature, handling guidance, or RG policy notes…"
                  className="glass-input resize-none"
                />
              </div>
            </div>

            {/* Initial Batch Section (Create mode only) */}
            {mode === 'create' && (
              <div className="pt-5 border-t border-slate-200/80 dark:border-slate-800/80 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                      Initial Batch & Expiration Schedule
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Expiration Date required. Lot / Batch # is optional.
                    </p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={handlePackagingFileChange}
                      className="hidden"
                    />
                    <button
                      type="button"
                      disabled={scanningPackaging}
                      onClick={() => setWebcamMode('photo')}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border border-slate-300/80 dark:border-slate-700/80 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Camera Expiry Scan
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
                      Photo Expiry Scan
                    </button>
                  </div>
                </div>

                {packagingFeedback && (
                  <p className="text-xs text-sky-700 dark:text-sky-300 bg-sky-50/80 dark:bg-sky-950/35 border border-sky-200/70 dark:border-sky-800/60 rounded-lg px-3 py-2">
                    {packagingFeedback}
                  </p>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="init-batch-number"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Lot / Batch # (Optional)
                    </label>
                    <input
                      id="init-batch-number"
                      type="text"
                      value={batchNumber}
                      onChange={(e) => setBatchNumber(e.target.value)}
                      placeholder="Optional"
                      className="glass-input font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="init-batch-qty"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Quantity (Units) <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="init-batch-qty"
                      type="number"
                      min={0}
                      required
                      value={quantity}
                      onChange={(e) => setQuantity(Math.max(0, Number(e.target.value) || 0))}
                      className="glass-input font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="init-batch-expiry"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Expiration Date <span className="text-red-500">*</span>
                    </label>
                    <input
                      id="init-batch-expiry"
                      type="date"
                      required
                      value={expirationDate}
                      onChange={(e) => setExpirationDate(e.target.value)}
                      className="glass-input font-mono"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-start">
                  <div>
                    <label
                      htmlFor="init-batch-lead"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Pull-Out Alert Lead Time (days before expiry)
                    </label>
                    <input
                      id="init-batch-lead"
                      type="number"
                      min={0}
                      max={365}
                      value={pullOutLeadDays}
                      onChange={(e) =>
                        setPullOutLeadDays(
                          Math.max(0, Math.min(365, Number(e.target.value) || 0))
                        )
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
                      htmlFor="init-batch-location"
                      className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                    >
                      Shelf / Aisle Location Note (Optional)
                    </label>
                    <input
                      id="init-batch-location"
                      type="text"
                      value={locationNote}
                      onChange={(e) => setLocationNote(e.target.value)}
                      placeholder="e.g. Rx Bay B · Shelf 3"
                      className="glass-input"
                    />
                  </div>
                </div>

                {/* Live Pull-Out Date Preview Card */}
                <div className="rounded-xl bg-slate-100/85 dark:bg-slate-800/60 border border-slate-200/80 dark:border-slate-700/70 px-4 py-3 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <CalendarClock className="w-5 h-5 text-sky-600 dark:text-sky-400 shrink-0" />
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Scheduled Pull-Out Date Preview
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
                          Select an Expiration Date to calculate the pull-out schedule.
                        </p>
                      )}
                    </div>
                  </div>
                  {pullOutPreview && (
                    <div className="text-right shrink-0">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Lead Window</p>
                      <p className="text-xs font-mono font-semibold text-slate-800 dark:text-slate-200">
                        {pullOutLeadDays} days prior
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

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
                className="px-4 py-2 text-sm font-medium rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-60 transition-colors whitespace-nowrap"
              >
                {saving ? 'Saving…' : mode === 'create' ? 'Save Product & Batch' : 'Save Changes'}
              </button>
            </div>
          </form>
        </div>
      </div>

      {webcamMode === 'barcode' && (
        <WebcamBarcodeModal
          mode="barcode"
          title="Scan Product Barcode"
          subtitle="Hold the barcode inside the frame or scan with your USB handheld scanner."
          onClose={() => setWebcamMode(null)}
          onBarcodeDetected={(code) => {
            setBarcode(code);
            setWebcamMode(null);
          }}
        />
      )}

      {webcamMode === 'photo' && (
        <WebcamBarcodeModal
          mode="photo"
          title="Scan Packaging Expiry & Batch #"
          subtitle="Capture a clear photo of the EXP date and optional Lot/Batch print on the box."
          onClose={() => setWebcamMode(null)}
          onPhotoCaptured={(b64, mime) => {
            setWebcamMode(null);
            processPackagingImage(b64, mime);
          }}
        />
      )}
    </>
  );
}
