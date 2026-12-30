import type { ProductCategory, ReceiptRow, RgPolicyEntry } from '../types.ts';
import { isValidIsoDate } from './dateAndStatus.ts';

export function normalizeCode(raw: string): string {
  return String(raw ?? '')
    .trim()
    .replace(/[\s-]+/g, '')
    .toUpperCase();
}

export function stripLeadingZeros(code: string): string {
  const norm = normalizeCode(code);
  const stripped = norm.replace(/^0+/, '');
  return stripped || norm;
}

export function parseReturnPolicyDays(policyText: string, fallbackDays = 60): number {
  const raw = String(policyText ?? '').trim().toLowerCase();
  if (!raw) return clampLeadDays(fallbackDays);

  // "month of expiry", "month of expiration", "same month"
  if (/\b(month\s+of\s+expir|expir\w*\s+month|same\s+month|1\s*mo\b)/i.test(raw)) {
    return 30;
  }

  // "1 year before", "2 yrs"
  const yearMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:years?|yrs?|yr)\b/i);
  if (yearMatch) {
    return clampLeadDays(Math.round(parseFloat(yearMatch[1]) * 365));
  }

  // "2 MONTHS BEFORE EXPIRATION DATE", "6 mos", "3 mo", "4M", "3-month"
  const monthMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:months?|mos\.?|mo\.?|m\b|\-month)/i);
  if (monthMatch) {
    return clampLeadDays(Math.round(parseFloat(monthMatch[1]) * 30));
  }

  // "4 weeks before"
  const weekMatch = raw.match(/(\d+(?:\.\d+)?)\s*(?:weeks?|wks?|wk)\b/i);
  if (weekMatch) {
    return clampLeadDays(Math.round(parseFloat(weekMatch[1]) * 7));
  }

  // "15 DAYS BEFORE EXPIRATION", "90d", "45 day"
  const dayMatch = raw.match(/(\d+)\s*(?:days?|d\b)/i);
  if (dayMatch) {
    return clampLeadDays(parseInt(dayMatch[1], 10));
  }

  // "Non-returnable" / "No return" -> 0 or fallback? Keep fallback or 30? If explicitly "0" or "on expiry"
  if (/\b(on\s+expir|day\s+of\s+expir|0\s*day)/i.test(raw)) {
    return 0;
  }

  // Plain integer string e.g. "90"
  if (/^\d{1,3}$/.test(raw)) {
    return clampLeadDays(parseInt(raw, 10));
  }

  return clampLeadDays(fallbackDays);
}

export function clampLeadDays(days: number): number {
  if (!Number.isFinite(days)) return 60;
  return Math.max(0, Math.min(365, Math.round(days)));
}

export function normalizeCategory(raw: string): ProductCategory {
  const val = String(raw ?? '').trim().toLowerCase();
  if (
    val === 'pharma' ||
    val.includes('rx') ||
    val.includes('otc') ||
    val.includes('medicine') ||
    val.includes('drug') ||
    val.includes('pharmaceutical') ||
    val.includes('vitamin') ||
    val.includes('supplement')
  ) {
    return 'Pharma';
  }
  return 'Non-Pharma';
}

export interface DetectedColumns {
  sku: number;
  description: number;
  barcode: number;
  category: number;
  vendor: number;
  returnPolicy: number;
}

export function detectHeaderColumns(headers: string[]): DetectedColumns {
  const normHeaders = headers.map((h) =>
    String(h ?? '')
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim()
  );

  const findIndex = (patterns: RegExp[], exclude: number[] = []): number => {
    for (const pat of patterns) {
      const idx = normHeaders.findIndex((h, i) => !exclude.includes(i) && pat.test(h));
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const sku = findIndex([
    /^sku$/,
    /\bsku\b/,
    /\bitem\s*(code|id|no|num|number)\b/,
    /\bmaterial\s*(code|no)\b/,
    /\bproduct\s*(code|id)\b/,
  ]);

  const barcode = findIndex(
    [
      /\bbarcode\b/,
      /\bupc\b/,
      /\bean\b/,
      /\bgtin\b/,
      /\bscan\s*code\b/,
      /\bcode\s*128\b/,
    ],
    [sku]
  );

  const description = findIndex(
    [
      /^description$/,
      /\bitem\s*desc/,
      /\bproduct\s*(name|desc)/,
      /\bdesc/,
      /\bitem\s*name\b/,
      /^name$/,
      /\btitle\b/,
    ],
    [sku, barcode]
  );

  const returnPolicy = findIndex(
    [
      /\breturn\s*policy\b/,
      /\brg\s*policy\b/,
      /\bpull\s*out\b/,
      /\breturn\s*window\b/,
      /\bpolicy\b/,
      /\breturn\s*rule\b/,
      /\blead\s*(time|days)\b/,
      /\bexpiry\s*rule\b/,
    ],
    [sku, barcode, description]
  );

  const category = findIndex(
    [/^category$/, /\bcat\b/, /\bdept\b/, /\bdepartment\b/, /\bdivision\b/, /\bclass\b/],
    [sku, barcode, description, returnPolicy]
  );

  const vendor = findIndex(
    [/\bvendor\b/, /\bsupplier\b/, /\bprincipal\b/, /\bmanufacturer\b/, /\bdistributor\b/, /\bbrand\b/],
    [sku, barcode, description, returnPolicy, category]
  );

  return { sku, description, barcode, category, vendor, returnPolicy };
}

export function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  const text = csvText.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    const next = text[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        cell += ch;
      }
    } else {
      if (ch === '"') {
        inQuotes = true;
      } else if (ch === ',') {
        row.push(cell.trim());
        cell = '';
      } else if (ch === '\r' && next === '\n') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
        i++;
      } else if (ch === '\n' || ch === '\r') {
        row.push(cell.trim());
        rows.push(row);
        row = [];
        cell = '';
      } else {
        cell += ch;
      }
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell.trim());
    rows.push(row);
  }

  return rows.filter((r) => r.some((c) => c.trim().length > 0));
}

export function parsePolicyTable(
  matrix: string[][],
  defaultLeadDays = 60
): RgPolicyEntry[] {
  if (matrix.length < 2) return [];

  // Find the best header row within the first 5 rows
  let headerRowIndex = 0;
  let bestCols: DetectedColumns = detectHeaderColumns(matrix[0]);
  let bestScore = Object.values(bestCols).filter((i) => i !== -1).length;

  for (let r = 1; r < Math.min(5, matrix.length); r++) {
    const cols = detectHeaderColumns(matrix[r]);
    const score = Object.values(cols).filter((i) => i !== -1).length;
    if (score > bestScore) {
      bestScore = score;
      bestCols = cols;
      headerRowIndex = r;
    }
  }

  const entries: RgPolicyEntry[] = [];
  for (let r = headerRowIndex + 1; r < matrix.length; r++) {
    const row = matrix[r];
    if (!row || row.every((c) => !String(c ?? '').trim())) continue;

    const get = (idx: number) => (idx >= 0 && idx < row.length ? String(row[idx] ?? '').trim() : '');
    const sku = get(bestCols.sku);
    const description = get(bestCols.description);
    const barcode = get(bestCols.barcode);
    const categoryRaw = get(bestCols.category);
    const vendor = get(bestCols.vendor);
    const returnPolicyText = get(bestCols.returnPolicy);

    if (!description && !sku && !barcode) continue;

    const pullOutDays = parseReturnPolicyDays(returnPolicyText, defaultLeadDays);
    entries.push({
      id: `rg-${r}-${normalizeCode(sku || barcode || String(r))}`,
      sku: sku || `SKU-${r}`,
      description: description || sku || barcode,
      barcode: normalizeCode(barcode),
      category: normalizeCategory(categoryRaw || description),
      vendor: vendor || 'General Supplier',
      returnPolicyText: returnPolicyText || `${pullOutDays} days before expiry`,
      pullOutDays,
    });
  }

  return entries;
}

export interface PolicyMatchResult {
  entry: RgPolicyEntry;
  matchType: 'exact-barcode' | 'trimmed-barcode' | 'sku' | 'description';
}

export function matchRgPolicyByBarcodeOrSku(
  code: string,
  entries: RgPolicyEntry[]
): PolicyMatchResult | null {
  const norm = normalizeCode(code);
  if (!norm) return null;
  const trimmed = stripLeadingZeros(norm);

  // 1. Exact barcode match
  for (const entry of entries) {
    if (entry.barcode && normalizeCode(entry.barcode) === norm) {
      return { entry, matchType: 'exact-barcode' };
    }
  }

  // 2. Leading-zero-trimmed barcode match
  for (const entry of entries) {
    if (entry.barcode && stripLeadingZeros(entry.barcode) === trimmed) {
      return { entry, matchType: 'trimmed-barcode' };
    }
  }

  // 3. Exact SKU match
  for (const entry of entries) {
    if (entry.sku && normalizeCode(entry.sku) === norm) {
      return { entry, matchType: 'sku' };
    }
  }

  return null;
}

function tokenizeDescription(text: string): string[] {
  return String(text ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .split(' ')
    .filter((w) => w.length >= 2);
}

export function matchRgPolicyForReceiptRow(
  barcode: string,
  description: string,
  entries: RgPolicyEntry[]
): PolicyMatchResult | null {
  // First try barcode/SKU exact or trimmed match
  if (barcode.trim()) {
    const codeMatch = matchRgPolicyByBarcodeOrSku(barcode, entries);
    if (codeMatch) return codeMatch;
  }

  // Next match by Description tokens
  const queryNorm = description.trim().toLowerCase();
  if (!queryNorm) return null;

  // Exact or substring match
  for (const entry of entries) {
    const entryNorm = entry.description.trim().toLowerCase();
    if (entryNorm === queryNorm || (queryNorm.length >= 6 && (entryNorm.includes(queryNorm) || queryNorm.includes(entryNorm)))) {
      return { entry, matchType: 'description' };
    }
  }

  // Token overlap score (Jaccard / recall weighted)
  const queryTokens = new Set(tokenizeDescription(queryNorm));
  if (queryTokens.size === 0) return null;

  let bestEntry: RgPolicyEntry | null = null;
  let bestScore = 0;

  for (const entry of entries) {
    const entryTokens = new Set(tokenizeDescription(entry.description));
    if (entryTokens.size === 0) continue;

    let overlap = 0;
    for (const token of queryTokens) {
      if (entryTokens.has(token)) overlap++;
    }

    const score = overlap / Math.min(queryTokens.size, entryTokens.size);
    const unionScore = overlap / (queryTokens.size + entryTokens.size - overlap);
    const combined = score * 0.65 + unionScore * 0.35;

    if (overlap >= 2 && combined >= 0.52 && combined > bestScore) {
      bestScore = combined;
      bestEntry = entry;
    }
  }

  if (bestEntry) {
    return { entry: bestEntry, matchType: 'description' };
  }

  return null;
}

export function isReceiptRowReadyForAutoAdd(row: ReceiptRow): boolean {
  return Boolean(
    !row.autoAdded &&
      row.barcode.trim().length > 0 &&
      row.description.trim().length > 0 &&
      Number.isFinite(row.quantity) &&
      row.quantity > 0 &&
      isValidIsoDate(row.expirationDate) &&
      row.matchedPolicy !== null
  );
}
