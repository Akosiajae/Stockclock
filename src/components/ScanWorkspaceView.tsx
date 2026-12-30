import { useEffect, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Archive,
  CalendarClock,
  Camera,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
  Plus,
  RotateCcw,
  ScanBarcode,
  Search,
  Table2,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  Product,
  ReceiptRow,
  RgPolicyEntry,
  RgPolicyMeta,
  StoreSettings,
} from '../types.ts';
import type { ProductFormPrefill } from './ProductFormModal.tsx';
import { api } from '../api.ts';
import {
  calculatePullOutDate,
  evaluateProduct,
  formatCountdownLabel,
  formatDisplayDate,
  getLocalTodayIso,
  isValidIsoDate,
} from '../utils/dateAndStatus.ts';
import {
  isReceiptRowReadyForAutoAdd,
  matchRgPolicyByBarcodeOrSku,
  matchRgPolicyForReceiptRow,
  normalizeCode,
  stripLeadingZeros,
} from '../utils/rgPolicyParser.ts';
import { StatusLabel } from './StatusText.tsx';
import { WebcamBarcodeModal } from './WebcamBarcodeModal.tsx';
import { ReceiptRowEditorModal } from './ReceiptRowEditorModal.tsx';

export type ScanWorkspaceMode = 'barcode' | 'receipt-table';

interface ScanWorkspaceViewProps {
  mode: ScanWorkspaceMode;
  onModeChange: (mode: ScanWorkspaceMode) => void;
  products: Product[];
  settings: StoreSettings;
  rgPolicyMeta: RgPolicyMeta;
  rgPolicyEntries: RgPolicyEntry[];
  onInspectProduct: (productId: string) => void;
  onOpenAddProductWithPrefill: (prefill: ProductFormPrefill) => void;
  onPullBatch: (batchId: string, productName: string) => Promise<void>;
  onUploadRgPolicy: (filename: string, contentBase64: string) => Promise<void>;
  onResetRgPolicy: () => Promise<void>;
  onAutoAddReceiptRow: (row: ReceiptRow) => Promise<{ productId: string; batchId: string; createdNewProduct: boolean }>;
}

export function ScanWorkspaceView({
  mode,
  onModeChange,
  products,
  settings,
  rgPolicyMeta,
  rgPolicyEntries,
  onInspectProduct,
  onOpenAddProductWithPrefill,
  onPullBatch,
  onUploadRgPolicy,
  onResetRgPolicy,
  onAutoAddReceiptRow,
}: ScanWorkspaceViewProps) {
  // Barcode Mode state
  const [scanInput, setScanInput] = useState('');
  const [submittedCode, setSubmittedCode] = useState('');
  const [webcamBarcodeOpen, setWebcamBarcodeOpen] = useState(false);
  const barcodeInputRef = useRef<HTMLInputElement | null>(null);

  // Auto-add Receipt Table Mode state
  const [autoAddEnabled, setAutoAddEnabled] = useState(true);
  const [receiptRows, setReceiptRows] = useState<ReceiptRow[]>([]);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [uploadingPolicy, setUploadingPolicy] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [webcamReceiptOpen, setWebcamReceiptOpen] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [tableBanner, setTableBanner] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const policyFileRef = useRef<HTMLInputElement | null>(null);
  const receiptFileRef = useRef<HTMLInputElement | null>(null);
  const processingRowIdsRef = useRef<Set<string>>(new Set());

  const todayIso = getLocalTodayIso();

  useEffect(() => {
    if (mode === 'barcode') {
      barcodeInputRef.current?.focus();
    }
  }, [mode]);

  // Re-evaluate RG Policy matches when policy catalog changes
  useEffect(() => {
    setReceiptRows((prev) =>
      prev.map((row) => {
        if (row.autoAdded || row.matchType === 'manual') return row;
        const match = matchRgPolicyForReceiptRow(row.barcode, row.description, rgPolicyEntries);
        return {
          ...row,
          matchedPolicy: match?.entry ?? null,
          matchType: match?.matchType ?? 'none',
        };
      })
    );
  }, [rgPolicyEntries]);

  // Automatic adding whenever Auto-add toggle is ON and a row meets all criteria
  useEffect(() => {
    if (!autoAddEnabled) return;

    const readyRows = receiptRows.filter(
      (r) => isReceiptRowReadyForAutoAdd(r) && !processingRowIdsRef.current.has(r.id)
    );
    if (readyRows.length === 0) return;

    readyRows.forEach(async (row) => {
      processingRowIdsRef.current.add(row.id);
      try {
        const result = await onAutoAddReceiptRow(row);
        setReceiptRows((prev) =>
          prev.map((item) =>
            item.id === row.id
              ? {
                  ...item,
                  autoAdded: true,
                  addedProductId: result.productId,
                  addedBatchId: result.batchId,
                  addedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                }
              : item
          )
        );
        setTableBanner({
          tone: 'success',
          message: `Auto-added "${row.description}" (${row.quantity} units, Exp ${row.expirationDate}) to Inventory using ${row.matchedPolicy?.pullOutDays}d RG Policy rule.`,
        });
      } catch (err) {
        setTableBanner({
          tone: 'error',
          message: err instanceof Error ? err.message : 'Auto-add failed for a receipt row.',
        });
      } finally {
        processingRowIdsRef.current.delete(row.id);
      }
    });
  }, [receiptRows, autoAddEnabled, onAutoAddReceiptRow]);

  // Barcode Lookup computation
  const normalizedQuery = normalizeCode(submittedCode);
  const trimmedQuery = stripLeadingZeros(submittedCode);

  const matchedInventoryProduct = normalizedQuery
    ? products.find((p) => {
        const pBar = normalizeCode(p.barcode);
        const pSku = normalizeCode(p.sku);
        return (
          (pBar && (pBar === normalizedQuery || stripLeadingZeros(pBar) === trimmedQuery)) ||
          (pSku && pSku === normalizedQuery)
        );
      }) ?? null
    : null;

  const inventoryEvaluation = matchedInventoryProduct
    ? evaluateProduct(matchedInventoryProduct, settings, todayIso)
    : null;

  const matchedPolicyOnly =
    normalizedQuery && !matchedInventoryProduct
      ? matchRgPolicyByBarcodeOrSku(submittedCode, rgPolicyEntries)
      : null;

  function triggerBarcodeLookup(raw: string) {
    const cleaned = raw.trim();
    if (!cleaned) return;
    setScanInput(cleaned);
    setSubmittedCode(cleaned);
  }

  async function handlePolicyFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPolicy(true);
    setTableBanner(null);
    try {
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || '').split(',')[1] || '');
        reader.onerror = () => reject(new Error('Failed to read file.'));
        reader.readAsDataURL(file);
      });
      await onUploadRgPolicy(file.name, base64);
      setTableBanner({
        tone: 'success',
        message: `Loaded and persisted RG Policy file "${file.name}" into local SQLite storage.`,
      });
    } catch (err) {
      setTableBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Could not parse RG Policy file.',
      });
    } finally {
      setUploadingPolicy(false);
      e.target.value = '';
    }
  }

  async function handleReceiptImagePayload(base64: string, mimeType: string) {
    setScanningReceipt(true);
    setTableBanner(null);
    try {
      const { items } = await api.scanReceiptImage(base64, mimeType);
      if (items.length === 0) {
        setTableBanner({
          tone: 'info',
          message: 'No line items were detected in that receipt image. Try a sharper photo or add rows manually.',
        });
        return;
      }

      const newRows: ReceiptRow[] = items.map((item, idx) => {
        const match = matchRgPolicyForReceiptRow(item.barcode, item.description, rgPolicyEntries);
        return {
          id: `rcpt-${Date.now()}-${idx}`,
          barcode: item.barcode || match?.entry.barcode || '',
          description: item.description,
          quantity: item.quantity > 0 ? item.quantity : 1,
          batchNumber: item.batchNumber || '',
          expirationDate: item.expirationDate || '', // strictly from delivery image, NEVER auto-filled
          matchedPolicy: match?.entry ?? null,
          matchType: match?.matchType ?? 'none',
          autoAdded: false,
        };
      });

      setReceiptRows((prev) => [...newRows, ...prev]);
      setTableBanner({
        tone: 'info',
        message: `Extracted ${newRows.length} line ${newRows.length === 1 ? 'item' : 'items'} from delivery receipt image.`,
      });
    } catch (err) {
      setTableBanner({
        tone: 'error',
        message: err instanceof Error ? err.message : 'Failed to scan delivery receipt image.',
      });
    } finally {
      setScanningReceipt(false);
    }
  }

  function readAndScanReceiptFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const base64 = dataUrl.split(',')[1] || '';
      handleReceiptImagePayload(base64, file.type || 'image/jpeg');
    };
    reader.readAsDataURL(file);
  }

  function handleAddManualRow() {
    const newRow: ReceiptRow = {
      id: `rcpt-manual-${Date.now()}`,
      barcode: '',
      description: '',
      quantity: 12,
      batchNumber: '',
      expirationDate: '',
      matchedPolicy: null,
      matchType: 'none',
      autoAdded: false,
    };
    setReceiptRows((prev) => [newRow, ...prev]);
    setEditingRowId(newRow.id);
  }

  function handleUpdateInlineDate(rowId: string, nextDate: string) {
    setReceiptRows((prev) =>
      prev.map((r) => (r.id === rowId ? { ...r, expirationDate: nextDate } : r))
    );
  }

  const editingRow = receiptRows.find((r) => r.id === editingRowId) ?? null;

  return (
    <div className="space-y-6">
      {/* 2-Mode Segmented Header */}
      <section className="glass-surface rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-lg font-bold text-slate-900 dark:text-slate-100">Scan Workspace</h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Switch between instant barcode verification and automated delivery receipt intake.
          </p>
        </div>

        <div
          role="tablist"
          aria-label="Scan workspace mode"
          className="flex items-center gap-1 p-1 rounded-xl bg-slate-200/75 dark:bg-slate-800/80 shrink-0"
        >
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'barcode'}
            onClick={() => onModeChange('barcode')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mode === 'barcode'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <ScanBarcode className="w-4 h-4" />
            Barcode Mode
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'receipt-table'}
            onClick={() => onModeChange('receipt-table')}
            className={`inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg transition-colors whitespace-nowrap ${
              mode === 'receipt-table'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Table2 className="w-4 h-4" />
            Auto-add When Table Criteria Met
          </button>
        </div>
      </section>

      {/* MODE 1: BARCODE MODE */}
      {mode === 'barcode' && (
        <div className="space-y-6">
          <section className="glass-surface rounded-2xl p-6 space-y-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                USB / Bluetooth Handheld & Webcam Barcode Lookup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Scan directly with a keyboard-wedge scanner (auto-submits on Enter), use your webcam, or type a UPC / EAN / SKU.
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerBarcodeLookup(scanInput);
              }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  aria-label="Barcode or SKU scanner input"
                  value={scanInput}
                  onChange={(e) => setScanInput(e.target.value)}
                  placeholder="Scan barcode or enter UPC / EAN / SKU and press Enter…"
                  className="glass-input !pl-10 !py-2.5 font-mono text-sm"
                />
              </div>
              <button
                type="submit"
                className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
              >
                Lookup Code
              </button>
              <button
                type="button"
                onClick={() => setWebcamBarcodeOpen(true)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                <Camera className="w-4 h-4" />
                Webcam Scanner
              </button>
            </form>

            {/* Quick keyboard/mouse test scan buttons */}
            {(() => {
              const stockedCodes = new Set(products.map((p) => stripLeadingZeros(p.barcode)));
              const unstockedPolicy = rgPolicyEntries.find(
                (e) => e.barcode && !stockedCodes.has(stripLeadingZeros(e.barcode))
              );
              const sampleRgCode = unstockedPolicy?.barcode || '4800223344556';
              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>Quick test scans:</span>
                  <button
                    type="button"
                    onClick={() => triggerBarcodeLookup('4800100200303')}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                  >
                    4800100200303 (Expired)
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => triggerBarcodeLookup('4800100200301')}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
                  >
                    4800100200301 (Pull-Out Due)
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => triggerBarcodeLookup(sampleRgCode)}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                  >
                    {sampleRgCode} (RG Policy Match)
                  </button>
                </div>
              );
            })()}
          </section>

          {/* Lookup Result Area */}
          {submittedCode && inventoryEvaluation && (
            <section className="glass-surface rounded-2xl overflow-hidden">
              {/* Prominent Safety Warning Banner when Expired or Pull-Out Due */}
              {inventoryEvaluation.hasExpired ? (
                <div
                  role="alert"
                  className="bg-red-600 text-white px-6 py-4 flex items-center gap-3"
                >
                  <AlertOctagon className="w-6 h-6 shrink-0" />
                  <div>
                    <p className="text-sm font-bold tracking-wide">
                      DO NOT SELL — EXPIRED BATCH DETECTED
                    </p>
                    <p className="text-xs text-red-100 mt-0.5">
                      Remove expired shelf stock immediately and quarantine before dispensing or checkout.
                    </p>
                  </div>
                </div>
              ) : inventoryEvaluation.hasPullOutDue ? (
                <div
                  role="alert"
                  className="bg-orange-600 text-white px-6 py-4 flex items-center gap-3"
                >
                  <AlertTriangle className="w-6 h-6 shrink-0" />
                  <div>
                    <p className="text-sm font-bold tracking-wide">
                      PULL-OUT DUE — REMOVE FROM SHELF
                    </p>
                    <p className="text-xs text-orange-100 mt-0.5">
                      This product has an active batch past its scheduled RG return pull-out date.
                    </p>
                  </div>
                </div>
              ) : null}

              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <StatusLabel state={inventoryEvaluation.primaryState} />
                      <span aria-hidden="true">·</span>
                      <span>{inventoryEvaluation.product.category}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{inventoryEvaluation.product.sku}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{inventoryEvaluation.product.barcode}</span>
                    </div>
                    <h3 className="text-xl font-bold text-slate-900 dark:text-slate-100 mt-1">
                      {inventoryEvaluation.product.name}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {inventoryEvaluation.nearestBatch &&
                      (inventoryEvaluation.hasExpired || inventoryEvaluation.hasPullOutDue) &&
                      inventoryEvaluation.nearestBatch.batch.status === 'Active' && (
                        <button
                          type="button"
                          onClick={() =>
                            onPullBatch(
                              inventoryEvaluation.nearestBatch!.batch.id,
                              inventoryEvaluation.product.name
                            )
                          }
                          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-orange-600 text-white hover:bg-orange-700 transition-colors whitespace-nowrap"
                        >
                          <Archive className="w-4 h-4" />
                          Pull Nearest Batch
                        </button>
                      )}
                    <button
                      type="button"
                      onClick={() => onInspectProduct(inventoryEvaluation.product.id)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap"
                    >
                      Inspect Batches ({inventoryEvaluation.evaluations.length})
                    </button>
                  </div>
                </div>

                {inventoryEvaluation.nearestBatch && (
                  <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200/75 dark:border-slate-800/75 text-xs">
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Nearest Batch</dt>
                      <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {inventoryEvaluation.nearestBatch.batch.batchNumber || 'No Batch #'}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Expiration Date</dt>
                      <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatDisplayDate(inventoryEvaluation.nearestBatch.batch.expirationDate)} (
                        {formatCountdownLabel(inventoryEvaluation.nearestBatch.daysUntilExpiry)})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Scheduled Pull-Out</dt>
                      <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                        {formatDisplayDate(inventoryEvaluation.nearestBatch.pullOutDate)} (
                        {formatCountdownLabel(inventoryEvaluation.nearestBatch.daysUntilPullOut)})
                      </dd>
                    </div>
                    <div>
                      <dt className="text-slate-500 dark:text-slate-400">Active Stock</dt>
                      <dd className="font-mono font-bold text-slate-900 dark:text-slate-100 mt-0.5 tabular-nums">
                        {inventoryEvaluation.totalActiveUnits} units
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </section>
          )}

          {/* Not in Inventory, Matched in RG Policy */}
          {submittedCode && !inventoryEvaluation && matchedPolicyOnly && (
            <section className="glass-surface rounded-2xl overflow-hidden border-emerald-300/80 dark:border-emerald-800/70">
              <div className="bg-emerald-600/12 dark:bg-emerald-500/15 px-6 py-4 border-b border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    RG Policy Match · {rgPolicyMeta.filename}
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                    Not yet in local Inventory. Found exact policy match ready for one-click auto-fill.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {matchedPolicyOnly.entry.description}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {matchedPolicyOnly.entry.category} · {matchedPolicyOnly.entry.vendor}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenAddProductWithPrefill({
                        barcode: submittedCode,
                        name: matchedPolicyOnly.entry.description,
                        sku: matchedPolicyOnly.entry.sku,
                        category: matchedPolicyOnly.entry.category,
                        supplier: matchedPolicyOnly.entry.vendor,
                        notes: `${matchedPolicyOnly.entry.description} · RG Policy: ${matchedPolicyOnly.entry.returnPolicyText}`,
                        pullOutLeadDays: matchedPolicyOnly.entry.pullOutDays,
                      })
                    }
                    className="inline-flex items-center gap-2 px-4 py-2.5 text-xs font-semibold rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="w-4 h-4" />
                    Add Product (Auto-Fill SKU & Description)
                  </button>
                </div>

                <dl className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-4 border-t border-slate-200/75 dark:border-slate-800/75 text-xs">
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">SKU</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {matchedPolicyOnly.entry.sku}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Barcode</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {matchedPolicyOnly.entry.barcode || submittedCode}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Category</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {matchedPolicyOnly.entry.category}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Return Policy Pull-Out</dt>
                    <dd className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {matchedPolicyOnly.entry.pullOutDays} days ({matchedPolicyOnly.entry.returnPolicyText})
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          )}

          {/* Not Found in Inventory or RG Policy */}
          {submittedCode && !inventoryEvaluation && !matchedPolicyOnly && (
            <section className="glass-surface rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Barcode Not Found
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  Code <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">{submittedCode}</span> was not found in local Inventory or in {rgPolicyMeta.filename}.
                </p>
              </div>
              <button
                type="button"
                onClick={() => onOpenAddProductWithPrefill({ barcode: submittedCode })}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                Add New Product
              </button>
            </section>
          )}
        </div>
      )}

      {/* MODE 2: AUTO-ADD WHEN TABLE CRITERIA MET */}
      {mode === 'receipt-table' && (
        <div className="space-y-5">
          {/* Top Row: RG Policy File + Delivery Receipt Capture */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5 items-stretch">
            {/* RG Policy Upload Card */}
            <section className="glass-surface rounded-2xl p-5 flex flex-col justify-between gap-4">
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    RG Policy Catalog (.xlsx / .csv)
                  </h2>
                  <span className="text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    {rgPolicyMeta.rowCount} rules
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Active file:{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {rgPolicyMeta.filename}
                  </span>
                  {rgPolicyMeta.isDefault ? ' (Default catalog)' : ' (Custom uploaded)'}. Columns and return policy pull-out days are detected automatically.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                <input
                  ref={policyFileRef}
                  type="file"
                  accept=".xlsx,.csv"
                  onChange={handlePolicyFileSelected}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={uploadingPolicy}
                  onClick={() => policyFileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {uploadingPolicy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                  )}
                  Upload RG Policy (.xlsx / .csv)
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await onResetRgPolicy();
                    setTableBanner({
                      tone: 'info',
                      message: 'Reset RG Policy catalog to the built-in default rules.',
                    });
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Reset to Default
                </button>
              </div>
            </section>

            {/* Delivery Receipt Image Dropzone & Webcam */}
            <section
              onDragOver={(e) => {
                e.preventDefault();
                setDragActive(true);
              }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                const file = e.dataTransfer.files?.[0];
                if (file && file.type.startsWith('image/')) {
                  readAndScanReceiptFile(file);
                }
              }}
              className={`glass-surface rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors ${
                dragActive ? 'border-sky-500 bg-sky-50/70 dark:bg-sky-950/35' : ''
              }`}
            >
              <div className="space-y-1.5">
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Scan / Upload Delivery Receipt Image
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Drop a packing list or delivery receipt photo here. Expiration dates are read strictly from the image and never auto-filled.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/70 dark:border-slate-800/70">
                <input
                  ref={receiptFileRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) readAndScanReceiptFile(file);
                    e.target.value = '';
                  }}
                  className="hidden"
                />
                <button
                  type="button"
                  disabled={scanningReceipt}
                  onClick={() => receiptFileRef.current?.click()}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-50 transition-colors whitespace-nowrap"
                >
                  {scanningReceipt ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Upload className="w-3.5 h-3.5" />
                  )}
                  {scanningReceipt ? 'Extracting Table…' : 'Upload Receipt Image'}
                </button>
                <button
                  type="button"
                  disabled={scanningReceipt}
                  onClick={() => setWebcamReceiptOpen(true)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300/85 dark:border-slate-700/85 text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
                >
                  <Camera className="w-3.5 h-3.5" />
                  Webcam Capture
                </button>
              </div>
            </section>
          </div>

          {tableBanner && (
            <div
              role="status"
              className={`rounded-xl px-4 py-3 text-xs border flex items-center justify-between gap-3 ${
                tableBanner.tone === 'success'
                  ? 'bg-emerald-50/90 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800/70 text-emerald-800 dark:text-emerald-200'
                  : tableBanner.tone === 'error'
                  ? 'bg-red-50/90 dark:bg-red-950/40 border-red-200 dark:border-red-800/70 text-red-700 dark:text-red-300'
                  : 'bg-sky-50/90 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800/70 text-sky-800 dark:text-sky-200'
              }`}
            >
              <span>{tableBanner.message}</span>
              <button
                type="button"
                onClick={() => setTableBanner(null)}
                className="text-xs underline shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          {/* 5-Column Glassmorphic Delivery Receipt Data Table */}
          <section className="glass-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200/75 dark:border-slate-800/75 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-4">
                <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={autoAddEnabled}
                    onChange={(e) => setAutoAddEnabled(e.target.checked)}
                    className="w-4 h-4 accent-emerald-600 rounded"
                  />
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Auto-add When Table Criteria Met
                  </span>
                </label>
                <span className="hidden md:inline text-xs text-slate-500 dark:text-slate-400">
                  Criteria: UPC/EAN + Description + Qty &gt; 0 + Expiration Date + RG Policy Match (Batch optional)
                </span>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={handleAddManualRow}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Add Manual Row
                </button>
                {receiptRows.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptRows([]);
                      setTableBanner(null);
                    }}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg text-slate-600 dark:text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50/70 dark:hover:bg-red-950/30 transition-colors whitespace-nowrap"
                  >
                    Clear Table
                  </button>
                )}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200/75 dark:border-slate-800/75 text-[11px] font-semibold text-slate-500 dark:text-slate-400 bg-slate-50/60 dark:bg-slate-900/40">
                    <th className="py-3 px-4">UPC / EAN</th>
                    <th className="py-3 px-4">Description</th>
                    <th className="py-3 px-4 text-right">Quantity</th>
                    <th className="py-3 px-4">Batch</th>
                    <th className="py-3 px-4">Expiration Date</th>
                    <th className="py-3 px-3 text-right w-16">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200/70 dark:divide-slate-800/70 text-xs">
                  {receiptRows.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="py-12 px-6 text-center text-slate-500 dark:text-slate-400">
                        <p className="font-medium text-slate-700 dark:text-slate-300">
                          No delivery receipt rows yet
                        </p>
                        <p className="mt-1">
                          Upload or capture a delivery receipt image, or click "Add Manual Row" to test automatic RG Policy matching and auto-add.
                        </p>
                      </td>
                    </tr>
                  ) : (
                    receiptRows.map((row) => {
                      const validDate = isValidIsoDate(row.expirationDate);
                      const pullOutDate =
                        validDate && row.matchedPolicy
                          ? calculatePullOutDate(row.expirationDate, row.matchedPolicy.pullOutDays)
                          : null;

                      return (
                        <tr
                          key={row.id}
                          onClick={() => setEditingRowId(row.id)}
                          className="cursor-pointer hover:bg-sky-50/55 dark:hover:bg-sky-950/25 transition-colors"
                        >
                          <td className="py-3 px-4 font-mono text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {row.barcode || (
                              <span className="text-amber-600 dark:text-amber-400 font-sans">
                                Click to enter UPC
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 min-w-[220px]">
                            <p className="font-medium text-slate-900 dark:text-slate-100">
                              {row.description || (
                                <span className="text-amber-600 dark:text-amber-400">
                                  Click to enter description
                                </span>
                              )}
                            </p>
                            <div className="mt-0.5 text-[11px]">
                              {row.autoAdded ? (
                                <span className="inline-flex items-center gap-1 font-medium text-emerald-700 dark:text-emerald-400">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Added to Inventory{row.addedAt ? ` at ${row.addedAt}` : ''} · {row.matchedPolicy?.sku}
                                </span>
                              ) : row.matchedPolicy ? (
                                <span className="text-emerald-700 dark:text-emerald-400 font-mono">
                                  RG Match: {row.matchedPolicy.sku} · {row.matchedPolicy.pullOutDays}d rule
                                </span>
                              ) : (
                                <span className="text-slate-500 dark:text-slate-400">
                                  No RG Policy match yet — click row to browse catalog
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-3 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                            {row.quantity}
                          </td>
                          <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300 whitespace-nowrap">
                            {row.batchNumber || '—'}
                          </td>
                          <td
                            className="py-3 px-4 whitespace-nowrap"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <input
                              type="date"
                              aria-label={`Expiration date for ${row.description || 'receipt row'}`}
                              value={row.expirationDate}
                              disabled={row.autoAdded}
                              onChange={(e) => handleUpdateInlineDate(row.id, e.target.value)}
                              className="rounded-md bg-white/80 dark:bg-slate-950/70 border border-slate-300/80 dark:border-slate-700/80 px-2 py-1 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-60"
                            />
                            {pullOutDate ? (
                              <p className="inline-flex items-center gap-1 text-[11px] font-mono text-sky-700 dark:text-sky-400 mt-1 block">
                                <CalendarClock className="w-3 h-3 inline mr-1" />
                                Pull-Out: {formatDisplayDate(pullOutDate)}
                              </p>
                            ) : !validDate ? (
                              <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1">
                                Required (from receipt or picker)
                              </p>
                            ) : null}
                          </td>
                          <td
                            className="py-3 px-3 text-right"
                            onClick={(e) => e.stopPropagation()}
                          >
                            <button
                              type="button"
                              onClick={() =>
                                setReceiptRows((prev) => prev.filter((item) => item.id !== row.id))
                              }
                              aria-label={`Delete receipt row ${row.description || row.id}`}
                              className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {webcamBarcodeOpen && (
        <WebcamBarcodeModal
          mode="barcode"
          title="Webcam Barcode Scanner"
          subtitle="Align the UPC, EAN, or Code 128 barcode inside the guide box."
          onClose={() => setWebcamBarcodeOpen(false)}
          onBarcodeDetected={(code) => {
            setWebcamBarcodeOpen(false);
            triggerBarcodeLookup(code);
          }}
        />
      )}

      {webcamReceiptOpen && (
        <WebcamBarcodeModal
          mode="photo"
          title="Capture Delivery Receipt"
          subtitle="Position the delivery receipt table clearly in view and capture."
          onClose={() => setWebcamReceiptOpen(false)}
          onPhotoCaptured={(b64, mime) => {
            setWebcamReceiptOpen(false);
            handleReceiptImagePayload(b64, mime);
          }}
        />
      )}

      {editingRow && (
        <ReceiptRowEditorModal
          row={editingRow}
          rgPolicyEntries={rgPolicyEntries}
          onClose={() => setEditingRowId(null)}
          onSave={(updated) => {
            setReceiptRows((prev) =>
              prev.map((r) => (r.id === updated.id ? updated : r))
            );
          }}
        />
      )}
    </div>
  );
}
