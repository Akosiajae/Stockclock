import type { Product, RgPolicyEntry } from '../types.ts';
import {
  matchRgPolicyForReceiptRow,
  normalizeCode,
  stripLeadingZeros,
} from './rgPolicyParser.ts';

export type LookupFieldMode = 'barcode' | 'sku' | 'description';

export interface LookupSuggestion {
  type: 'inventory' | 'policy';
  key: string;
  title: string;
  sku: string;
  barcode: string;
  category: string;
  pullOutDays?: number;
  product?: Product;
  policy?: RgPolicyEntry;
}

export interface LookupResult {
  product: Product | null;
  policyEntry: RgPolicyEntry | null;
  suggestions: LookupSuggestion[];
}

/**
 * Determines whether a sequence of keystroke timestamps came from a rapid
 * USB/Bluetooth HID handheld barcode scanner burst rather than manual typing.
 */
export function isScannerBurst(
  timestamps: number[],
  minChars = 5,
  maxAvgIntervalMs = 80
): boolean {
  if (timestamps.length < minChars) return false;
  const recent = timestamps.slice(-minChars);
  let totalDelta = 0;
  for (let i = 1; i < recent.length; i++) {
    const delta = recent[i] - recent[i - 1];
    if (delta < 0 || delta > 150) return false;
    totalDelta += delta;
  }
  const avg = totalDelta / (recent.length - 1);
  return avg <= maxAvgIntervalMs;
}

export function shouldAutoEnterBarcode(value: string, timestamps: number[]): boolean {
  const cleaned = value.trim();
  if (cleaned.length < 5) return false;
  return isScannerBurst(timestamps);
}

export function lookupInventoryAndPolicy(
  rawQuery: string,
  field: LookupFieldMode,
  products: Product[],
  rgPolicyEntries: RgPolicyEntry[]
): LookupResult {
  const trimmed = rawQuery.trim();
  if (!trimmed) {
    return { product: null, policyEntry: null, suggestions: [] };
  }

  const lower = trimmed.toLowerCase();
  const norm = normalizeCode(trimmed);
  const stripped = stripLeadingZeros(trimmed);

  let product: Product | null = null;
  let policyEntry: RgPolicyEntry | null = null;
  const suggestions: LookupSuggestion[] = [];
  const seenKeys = new Set<string>();

  const pushInventorySuggestion = (p: Product) => {
    const key = `inv:${p.id}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    suggestions.push({
      type: 'inventory',
      key,
      title: p.name,
      sku: p.sku,
      barcode: p.barcode,
      category: p.category,
      product: p,
    });
  };

  const pushPolicySuggestion = (e: RgPolicyEntry) => {
    const key = `rg:${e.id}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    suggestions.push({
      type: 'policy',
      key,
      title: e.description,
      sku: e.sku,
      barcode: e.barcode,
      category: e.category,
      pullOutDays: e.pullOutDays,
      policy: e,
    });
  };

  if (field === 'barcode') {
    product =
      products.find((p) => {
        const pb = normalizeCode(p.barcode);
        return pb && (pb === norm || stripLeadingZeros(pb) === stripped);
      }) ?? null;

    if (!product) {
      policyEntry =
        rgPolicyEntries.find((e) => {
          const eb = normalizeCode(e.barcode);
          return eb && (eb === norm || stripLeadingZeros(eb) === stripped);
        }) ?? null;
    }

    for (const p of products) {
      const pb = normalizeCode(p.barcode);
      if (pb && (pb.includes(norm) || stripLeadingZeros(pb).includes(stripped))) {
        pushInventorySuggestion(p);
      }
    }
    for (const e of rgPolicyEntries) {
      const eb = normalizeCode(e.barcode);
      if (eb && (eb.includes(norm) || stripLeadingZeros(eb).includes(stripped))) {
        pushPolicySuggestion(e);
      }
    }
  } else if (field === 'sku') {
    product =
      products.find((p) => normalizeCode(p.sku) === norm) ??
      products.find((p) => p.sku.toLowerCase().includes(lower)) ??
      null;

    if (!product) {
      policyEntry =
        rgPolicyEntries.find((e) => normalizeCode(e.sku) === norm) ??
        rgPolicyEntries.find((e) => e.sku.toLowerCase().includes(lower)) ??
        null;
    }

    for (const p of products) {
      if (p.sku.toLowerCase().includes(lower)) {
        pushInventorySuggestion(p);
      }
    }
    for (const e of rgPolicyEntries) {
      if (e.sku.toLowerCase().includes(lower)) {
        pushPolicySuggestion(e);
      }
    }
  } else {
    // field === 'description'
    product =
      products.find((p) => p.name.toLowerCase() === lower) ??
      products.find((p) => p.name.toLowerCase().includes(lower)) ??
      products.find((p) => p.notes.toLowerCase().includes(lower)) ??
      null;

    if (!product) {
      policyEntry =
        rgPolicyEntries.find((e) => e.description.toLowerCase() === lower) ??
        rgPolicyEntries.find((e) => e.description.toLowerCase().includes(lower)) ??
        matchRgPolicyForReceiptRow('', trimmed, rgPolicyEntries)?.entry ??
        null;
    }

    for (const p of products) {
      if (p.name.toLowerCase().includes(lower) || p.notes.toLowerCase().includes(lower)) {
        pushInventorySuggestion(p);
      }
    }
    for (const e of rgPolicyEntries) {
      if (e.description.toLowerCase().includes(lower)) {
        pushPolicySuggestion(e);
      }
    }
  }

  return {
    product,
    policyEntry,
    suggestions: suggestions.slice(0, 8),
  };
}
