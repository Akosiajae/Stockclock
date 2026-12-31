import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertOctagon,
  AlertTriangle,
  Archive,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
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
  matchRgPolicyForReceiptRow,
  stripLeadingZeros,
} from '../utils/rgPolicyParser.ts';
import {
  lookupInventoryAndPolicy,
  shouldAutoEnterBarcode,
  type LookupFieldMode,
  type LookupSuggestion,
} from '../utils/scannerLookup.ts';
import { StatusLabel } from './StatusText.tsx';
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
  // Barcode / Lookup Mode state
  const [lookupField, setLookupField] = useState<LookupFieldMode>('barcode');
  const [scanInput, setScanInput] = useState('');
  const [submittedQuery, setSubmittedQuery] = useState('');
  const [submittedField, setSubmittedField] = useState<LookupFieldMode>('barcode');
  const [selectedProductOverride, setSelectedProductOverride] = useState<Product | null>(null);
  const [selectedPolicyOverride, setSelectedPolicyOverride] = useState<RgPolicyEntry | null>(null);
  const [showSuggestions, setShowSuggestions] = useState(false);

  const barcodeInputRef = useRef<HTMLInputElement | null>(null);
  const keyTimestampsRef = useRef<number[]>([]);
  const autoEnterTimerRef = useRef<number | null>(null);
  const globalBufferRef = useRef<string>('');
  const globalBufferTimerRef = useRef<number | null>(null);

  // Auto-add Receipt Table Mode state
  const [autoAddEnabled, setAutoAddEnabled] = useState(true);
  const [receiptRows, setReceiptRows] = useState<ReceiptRow[]>([]);
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [uploadingPolicy, setUploadingPolicy] = useState(false);
  const [scanningReceipt, setScanningReceipt] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [tableBanner, setTableBanner] = useState<{
    tone: 'success' | 'info' | 'error';
    message: string;
  } | null>(null);

  const policyFileRef = useRef<HTMLInputElement | null>(null);
  const receiptFileRef = useRef<HTMLInputElement | null>(null);
  const processingRowIdsRef = useRef<Set<string>>(new Set());

  const todayIso = getLocalTodayIso();

  const triggerLookup = useCallback(
    (raw: string, fieldOverride?: LookupFieldMode, selectAfter = false) => {
      const cleaned = raw.trim();
      if (!cleaned) return;
      if (autoEnterTimerRef.current !== null) {
        window.clearTimeout(autoEnterTimerRef.current);
        autoEnterTimerRef.current = null;
      }
      keyTimestampsRef.current = [];
      const activeField = fieldOverride ?? lookupField;
      setScanInput(cleaned);
      setSubmittedQuery(cleaned);
      setSubmittedField(activeField);
      setSelectedProductOverride(null);
      setSelectedPolicyOverride(null);
      setShowSuggestions(false);

      if (selectAfter) {
        window.setTimeout(() => {
          barcodeInputRef.current?.focus();
          barcodeInputRef.current?.select();
        }, 0);
      }
    },
    [lookupField]
  );

  useEffect(() => {
    if (mode === 'barcode') {
      barcodeInputRef.current?.focus();
    }
  }, [mode, lookupField]);

  // Global USB/Bluetooth handheld scanner auto-capture & auto-enter when in Barcode/UPC mode
  useEffect(() => {
    if (mode !== 'barcode' || lookupField !== 'barcode') return;

    function handleGlobalKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      // Let focused inputs handle their own scanner burst directly
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
      // Do not intercept if a modal dialog is open
      if (document.querySelector('[role="dialog"]')) return;

      if (e.key === 'Enter' && globalBufferRef.current.trim().length >= 3) {
        e.preventDefault();
        const code = globalBufferRef.current.trim();
        globalBufferRef.current = '';
        if (globalBufferTimerRef.current !== null) {
          window.clearTimeout(globalBufferTimerRef.current);
          globalBufferTimerRef.current = null;
        }
        triggerLookup(code, 'barcode', true);
        return;
      }

      if (e.key.length === 1) {
        globalBufferRef.current += e.key;
        if (globalBufferTimerRef.current !== null) {
          window.clearTimeout(globalBufferTimerRef.current);
        }
        // Auto-enter once rapid handheld scanner burst stops (even without Enter suffix)
        globalBufferTimerRef.current = window.setTimeout(() => {
          const code = globalBufferRef.current.trim();
          globalBufferRef.current = '';
          globalBufferTimerRef.current = null;
          if (code.length >= 5) {
            triggerLookup(code, 'barcode', true);
          }
        }, 160);
      }
    }

    window.addEventListener('keydown', handleGlobalKeyDown);
    return () => {
      window.removeEventListener('keydown', handleGlobalKeyDown);
      if (globalBufferTimerRef.current !== null) {
        window.clearTimeout(globalBufferTimerRef.current);
      }
    };
  }, [mode, lookupField, triggerLookup]);

  useEffect(() => {
    return () => {
      if (autoEnterTimerRef.current !== null) {
        window.clearTimeout(autoEnterTimerRef.current);
      }
    };
  }, []);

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

  // Live suggestions while typing in SKU, Item Description, or Barcode mode
  const liveLookup = useMemo(
    () => lookupInventoryAndPolicy(scanInput, lookupField, products, rgPolicyEntries),
    [scanInput, lookupField, products, rgPolicyEntries]
  );

  // Submitted lookup result
  const submittedLookup = useMemo(
    () => lookupInventoryAndPolicy(submittedQuery, submittedField, products, rgPolicyEntries),
    [submittedQuery, submittedField, products, rgPolicyEntries]
  );

  const matchedInventoryProduct = selectedProductOverride
    ? products.find((p) => p.id === selectedProductOverride.id) ?? selectedProductOverride
    : submittedLookup.product;

  const inventoryEvaluation = matchedInventoryProduct
    ? evaluateProduct(matchedInventoryProduct, settings, todayIso)
    : null;

  const matchedPolicyOnly = !matchedInventoryProduct
    ? selectedPolicyOverride ?? submittedLookup.policyEntry
    : null;

  function handleSelectSuggestion(item: LookupSuggestion) {
    setShowSuggestions(false);
    const displayValue =
      lookupField === 'barcode'
        ? item.barcode || item.sku
        : lookupField === 'sku'
        ? item.sku
        : item.title;
    setScanInput(displayValue);
    setSubmittedQuery(displayValue);
    setSubmittedField(lookupField);
    if (item.type === 'inventory' && item.product) {
      setSelectedProductOverride(item.product);
      setSelectedPolicyOverride(null);
    } else if (item.type === 'policy' && item.policy) {
      setSelectedProductOverride(null);
      setSelectedPolicyOverride(item.policy);
    }
  }

  function handleScanInputChange(nextVal: string) {
    setScanInput(nextVal);
    setShowSuggestions(nextVal.trim().length > 0);

    if (lookupField === 'barcode') {
      const now = performance.now();
      const prev = keyTimestampsRef.current;
      // Reset burst buffer if pause > 220ms
      if (prev.length > 0 && now - prev[prev.length - 1] > 220) {
        keyTimestampsRef.current = [now];
      } else {
        keyTimestampsRef.current = [...prev.slice(-24), now];
      }

      if (autoEnterTimerRef.current !== null) {
        window.clearTimeout(autoEnterTimerRef.current);
        autoEnterTimerRef.current = null;
      }

      // If rapid USB handheld barcode scanner burst detected, auto-enter automatically
      if (shouldAutoEnterBarcode(nextVal, keyTimestampsRef.current)) {
        autoEnterTimerRef.current = window.setTimeout(() => {
          triggerLookup(nextVal, 'barcode', true);
        }, 160);
      }
    }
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
                Handheld Barcode Scanner & Catalog Lookup
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {lookupField === 'barcode'
                  ? 'USB/Bluetooth handheld scanners auto-enter automatically on scan — no click required.'
                  : lookupField === 'sku'
                  ? 'Search local Inventory and RG Policy records by exact or partial SKU.'
                  : 'Search local Inventory and RG Policy records by item description or product name.'}
              </p>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                triggerLookup(scanInput, lookupField, lookupField === 'barcode');
              }}
              className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5"
            >
              {/* Dropdown switching between Barcode/UPC, SKU, and Item Description */}
              <div className="relative shrink-0 sm:w-48">
                <label htmlFor="scan-lookup-field" className="sr-only">
                  Lookup field
                </label>
                <select
                  id="scan-lookup-field"
                  aria-label="Lookup field"
                  value={lookupField}
                  onChange={(e) => {
                    const nextField = e.target.value as LookupFieldMode;
                    setLookupField(nextField);
                    setScanInput('');
                    setSubmittedQuery('');
                    setSelectedProductOverride(null);
                    setSelectedPolicyOverride(null);
                    setShowSuggestions(false);
                    keyTimestampsRef.current = [];
                  }}
                  className="glass-input !py-2.5 !pr-9 appearance-none font-medium text-xs cursor-pointer"
                >
                  <option value="barcode">Barcode / UPC</option>
                  <option value="sku">SKU</option>
                  <option value="description">Item Description</option>
                </select>
                <ChevronDown
                  className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none"
                  aria-hidden="true"
                />
              </div>

              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  ref={barcodeInputRef}
                  type="text"
                  aria-label={
                    lookupField === 'barcode'
                      ? 'Barcode or UPC scanner input'
                      : lookupField === 'sku'
                      ? 'SKU lookup input'
                      : 'Item description lookup input'
                  }
                  value={scanInput}
                  onChange={(e) => handleScanInputChange(e.target.value)}
                  onFocus={() => {
                    if (scanInput.trim().length > 0) setShowSuggestions(true);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Tab' && lookupField === 'barcode' && scanInput.trim()) {
                      e.preventDefault();
                      triggerLookup(scanInput, 'barcode', true);
                    } else if (e.key === 'Escape') {
                      setShowSuggestions(false);
                    }
                  }}
                  placeholder={
                    lookupField === 'barcode'
                      ? 'Scan barcode / UPC (auto-enters automatically)…'
                      : lookupField === 'sku'
                      ? 'Enter SKU (e.g. PH-AMOX-500 or PH-LOSA-50)…'
                      : 'Search by item description (e.g. Amoxicillin, Losartan)…'
                  }
                  className={`glass-input !pl-10 !py-2.5 text-sm ${
                    lookupField === 'description' ? '' : 'font-mono'
                  }`}
                />

                {/* Live clickable suggestions dropdown for SKU / Item Description / partial Barcode */}
                {showSuggestions &&
                  scanInput.trim().length > 0 &&
                  liveLookup.suggestions.length > 0 &&
                  (lookupField !== 'barcode' || !submittedQuery || scanInput !== submittedQuery) && (
                    <div
                      role="listbox"
                      aria-label="Matching items"
                      className="absolute left-0 right-0 top-full mt-1.5 z-30 glass-modal rounded-xl overflow-hidden divide-y divide-slate-200/70 dark:divide-slate-800/70 max-h-64 overflow-y-auto"
                    >
                      {liveLookup.suggestions.map((item) => (
                        <button
                          key={item.key}
                          type="button"
                          role="option"
                          aria-selected={false}
                          onClick={() => handleSelectSuggestion(item)}
                          className="w-full text-left px-3.5 py-2.5 flex items-center justify-between gap-3 hover:bg-sky-50/80 dark:hover:bg-sky-950/35 transition-colors"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {item.title}
                            </p>
                            <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {item.sku} · {item.barcode || 'No barcode'} · {item.category}
                            </p>
                          </div>
                          <span
                            className={`text-[11px] font-semibold whitespace-nowrap shrink-0 ${
                              item.type === 'inventory'
                                ? 'text-sky-700 dark:text-sky-400'
                                : 'text-emerald-700 dark:text-emerald-400'
                            }`}
                          >
                            {item.type === 'inventory'
                              ? 'In Inventory'
                              : `RG Policy (${item.pullOutDays}d)`}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
              </div>

              <button
                type="submit"
                className="px-5 py-2.5 text-xs font-semibold rounded-lg bg-sky-600 text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
              >
                Lookup
              </button>
            </form>

            {/* Quick keyboard/mouse test lookup links adapted to selected dropdown mode */}
            {(() => {
              const stockedCodes = new Set(products.map((p) => stripLeadingZeros(p.barcode)));
              const unstockedPolicy = rgPolicyEntries.find(
                (e) => e.barcode && !stockedCodes.has(stripLeadingZeros(e.barcode))
              );
              const sampleRgCode = unstockedPolicy?.barcode || '4800223344556';
              const sampleRgSku = unstockedPolicy?.sku || 'PH-LOSA-50';
              const sampleRgDesc = unstockedPolicy?.description || 'Losartan Potassium 50mg Tablet 30s';

              if (lookupField === 'sku') {
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>Quick SKU lookups:</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup('PH-IBUP-100', 'sku')}
                      className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                    >
                      PH-IBUP-100 (Expired)
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup('PH-AMOX-500', 'sku')}
                      className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
                    >
                      PH-AMOX-500 (Pull-Out Due)
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup(sampleRgSku, 'sku')}
                      className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                    >
                      {sampleRgSku} (RG Policy Match)
                    </button>
                  </div>
                );
              }

              if (lookupField === 'description') {
                return (
                  <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                    <span>Quick description lookups:</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup('Pediatric Ibuprofen', 'description')}
                      className="text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                    >
                      Pediatric Ibuprofen (Expired)
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup('Amoxicillin 500mg', 'description')}
                      className="text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
                    >
                      Amoxicillin 500mg (Pull-Out Due)
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => triggerLookup(sampleRgDesc, 'description')}
                      className="text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                    >
                      {sampleRgDesc.split(' ').slice(0, 3).join(' ')} (RG Policy Match)
                    </button>
                  </div>
                );
              }

              return (
                <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>Quick test scans:</span>
                  <button
                    type="button"
                    onClick={() => triggerLookup('4800100200303', 'barcode')}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-red-600 dark:hover:text-red-400 transition-colors"
                  >
                    4800100200303 (Expired)
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => triggerLookup('4800100200301', 'barcode')}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-orange-600 dark:hover:text-orange-400 transition-colors"
                  >
                    4800100200301 (Pull-Out Due)
                  </button>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    onClick={() => triggerLookup(sampleRgCode, 'barcode')}
                    className="font-mono text-xs underline decoration-slate-300 dark:decoration-slate-700 underline-offset-2 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                  >
                    {sampleRgCode} (RG Policy Match)
                  </button>
                </div>
              );
            })()}
          </section>

          {/* Lookup Result Area */}
          {submittedQuery && inventoryEvaluation && (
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
          {submittedQuery && !inventoryEvaluation && matchedPolicyOnly && (
            <section className="glass-surface rounded-2xl overflow-hidden border-emerald-300/80 dark:border-emerald-800/70">
              <div className="bg-emerald-600/12 dark:bg-emerald-500/15 px-6 py-4 border-b border-emerald-200/80 dark:border-emerald-800/60 flex items-center gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <div>
                  <p className="text-sm font-bold text-emerald-900 dark:text-emerald-200">
                    RG Policy Match · {rgPolicyMeta.filename}
                  </p>
                  <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-0.5">
                    Not yet in local Inventory. Found policy match ready for one-click auto-fill.
                  </p>
                </div>
              </div>

              <div className="p-6 space-y-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <h3 className="text-lg font-bold text-slate-900 dark:text-slate-100">
                      {matchedPolicyOnly.description}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                      {matchedPolicyOnly.category} · {matchedPolicyOnly.vendor}
                    </p>
                  </div>

                  <button
                    type="button"
                    onClick={() =>
                      onOpenAddProductWithPrefill({
                        barcode:
                          matchedPolicyOnly.barcode ||
                          (submittedField === 'barcode' ? submittedQuery : ''),
                        name: matchedPolicyOnly.description,
                        sku: matchedPolicyOnly.sku,
                        category: matchedPolicyOnly.category,
                        supplier: matchedPolicyOnly.vendor,
                        notes: `${matchedPolicyOnly.description} · RG Policy: ${matchedPolicyOnly.returnPolicyText}`,
                        pullOutLeadDays: matchedPolicyOnly.pullOutDays,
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
                      {matchedPolicyOnly.sku}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Barcode</dt>
                    <dd className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                      {matchedPolicyOnly.barcode || '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Category</dt>
                    <dd className="font-medium text-slate-900 dark:text-slate-100 mt-0.5">
                      {matchedPolicyOnly.category}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-slate-500 dark:text-slate-400">Return Policy Pull-Out</dt>
                    <dd className="font-mono font-semibold text-emerald-700 dark:text-emerald-400 mt-0.5">
                      {matchedPolicyOnly.pullOutDays} days ({matchedPolicyOnly.returnPolicyText})
                    </dd>
                  </div>
                </dl>
              </div>
            </section>
          )}

          {/* Not Found in Inventory or RG Policy */}
          {submittedQuery && !inventoryEvaluation && !matchedPolicyOnly && (
            <section className="glass-surface rounded-2xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                  Item Not Found
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                  No match for{' '}
                  <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                    {submittedQuery}
                  </span>{' '}
                  ({submittedField === 'barcode' ? 'Barcode / UPC' : submittedField === 'sku' ? 'SKU' : 'Item Description'}) in local Inventory or in {rgPolicyMeta.filename}.
                </p>
              </div>
              <button
                type="button"
                onClick={() =>
                  onOpenAddProductWithPrefill(
                    submittedField === 'barcode'
                      ? { barcode: submittedQuery }
                      : submittedField === 'sku'
                      ? { sku: submittedQuery }
                      : { name: submittedQuery }
                  )
                }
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
