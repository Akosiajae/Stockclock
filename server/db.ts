import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import type {
  AppTheme,
  Batch,
  BatchRecordStatus,
  BootstrapPayload,
  Product,
  ProductCategory,
  RgPolicyEntry,
  RgPolicyMeta,
  StoreSettings,
} from '../src/types.ts';
import { addDaysToIso, getLocalTodayIso, isValidIsoDate } from '../src/utils/dateAndStatus.ts';
import { clampLeadDays, normalizeCategory, normalizeCode } from '../src/utils/rgPolicyParser.ts';

const DATA_DIR = path.resolve(process.cwd(), 'data');
const DB_PATH = path.resolve(DATA_DIR, 'stockclock.db');

let dbInstance: DatabaseSync | null = null;

function ensureDbPathSafe(): string {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const resolved = path.resolve(DB_PATH);
  if (!resolved.startsWith(DATA_DIR + path.sep)) {
    throw new Error('Invalid database path');
  }
  return resolved;
}

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbFile = ensureDbPathSafe();
  const db = new DatabaseSync(dbFile);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      sku TEXT NOT NULL,
      category TEXT NOT NULL CHECK(category IN ('Pharma', 'Non-Pharma')),
      brand TEXT NOT NULL DEFAULT '',
      supplier TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS batches (
      id TEXT PRIMARY KEY,
      product_id TEXT NOT NULL,
      batch_number TEXT NOT NULL DEFAULT '',
      quantity INTEGER NOT NULL DEFAULT 0,
      expiration_date TEXT NOT NULL,
      pull_out_lead_days INTEGER NOT NULL DEFAULT 60,
      status TEXT NOT NULL DEFAULT 'Active' CHECK(status IN ('Active', 'Sold Out', 'Pulled')),
      location_note TEXT NOT NULL DEFAULT '',
      pulled_at TEXT,
      pulled_note TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS store_settings (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      store_name TEXT NOT NULL,
      urgent_threshold_days INTEGER NOT NULL,
      warning_threshold_days INTEGER NOT NULL,
      low_stock_threshold INTEGER NOT NULL,
      default_pull_out_lead_days INTEGER NOT NULL,
      auto_pull_out_notifications INTEGER NOT NULL,
      daily_summary_notifications INTEGER NOT NULL,
      daily_summary_hour INTEGER NOT NULL,
      theme TEXT NOT NULL CHECK(theme IN ('system', 'light', 'dark'))
    );

    CREATE TABLE IF NOT EXISTS rg_policy_meta (
      id INTEGER PRIMARY KEY CHECK(id = 1),
      filename TEXT NOT NULL,
      uploaded_at TEXT NOT NULL,
      is_default INTEGER NOT NULL DEFAULT 1,
      row_count INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS rg_policy_entries (
      id TEXT PRIMARY KEY,
      sku TEXT NOT NULL,
      description TEXT NOT NULL,
      barcode TEXT NOT NULL DEFAULT '',
      category TEXT NOT NULL CHECK(category IN ('Pharma', 'Non-Pharma')),
      vendor TEXT NOT NULL DEFAULT '',
      return_policy_text TEXT NOT NULL DEFAULT '',
      pull_out_days INTEGER NOT NULL DEFAULT 60
    );
  `);

  seedDefaultsIfEmpty(db);
  dbInstance = db;
  return db;
}

export function getDefaultRgPolicyEntries(): RgPolicyEntry[] {
  return [
    {
      id: 'rg-def-1',
      sku: 'PH-AMOX-500',
      description: 'Amoxicillin 500mg Capsule (Box of 100)',
      barcode: '4800100200301',
      category: 'Pharma',
      vendor: 'Metro Pharma Distributors',
      returnPolicyText: '3 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 90,
    },
    {
      id: 'rg-def-2',
      sku: 'PH-CETI-10',
      description: 'Cetirizine Dihydrochloride 10mg Tablet 30s',
      barcode: '4800100200302',
      category: 'Pharma',
      vendor: 'Metro Pharma Distributors',
      returnPolicyText: '2 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 60,
    },
    {
      id: 'rg-def-3',
      sku: 'PH-IBUP-100',
      description: 'Pediatric Ibuprofen 100mg/5mL Oral Suspension 100mL',
      barcode: '4800100200303',
      category: 'Pharma',
      vendor: 'Pacific Health Labs',
      returnPolicyText: '60 DAYS BEFORE EXPIRATION',
      pullOutDays: 60,
    },
    {
      id: 'rg-def-4',
      sku: 'PH-OMEP-20',
      description: 'Omeprazole 20mg Delayed-Release Capsule 28s',
      barcode: '4800100200304',
      category: 'Pharma',
      vendor: 'MedCore Supply Co.',
      returnPolicyText: '2 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 60,
    },
    {
      id: 'rg-def-5',
      sku: 'PH-VITD-1000',
      description: 'Cholecalciferol Vitamin D3 1000 IU Softgel 60s',
      barcode: '4800100200305',
      category: 'Pharma',
      vendor: 'VitalWell Nutrition',
      returnPolicyText: 'MONTH OF EXPIRY',
      pullOutDays: 30,
    },
    {
      id: 'rg-def-6',
      sku: 'PH-VITC-500',
      description: 'Ascorbic Acid Vitamin C 500mg Capsule 100s',
      barcode: '4800100200306',
      category: 'Pharma',
      vendor: 'VitalWell Nutrition',
      returnPolicyText: '3 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 90,
    },
    {
      id: 'rg-def-7',
      sku: 'NP-SPF-50',
      description: 'DermShield Daily UV Sunscreen Lotion SPF50+ 100mL',
      barcode: '8809100200401',
      category: 'Non-Pharma',
      vendor: 'DermLab Consumer',
      returnPolicyText: '60 DAYS BEFORE EXPIRATION',
      pullOutDays: 60,
    },
    {
      id: 'rg-def-8',
      sku: 'NP-ELEC-LM',
      description: 'HydraPlus Electrolyte Oral Powder Lemon 10s',
      barcode: '8809100200402',
      category: 'Non-Pharma',
      vendor: 'WellBev Retail Supply',
      returnPolicyText: '30 DAYS BEFORE EXPIRATION',
      pullOutDays: 30,
    },
    {
      id: 'rg-def-9',
      sku: 'NP-MICE-400',
      description: 'PureCalm Gentle Micellar Cleansing Water 400mL',
      barcode: '8809100200403',
      category: 'Non-Pharma',
      vendor: 'DermLab Consumer',
      returnPolicyText: '90 DAYS BEFORE EXPIRATION',
      pullOutDays: 90,
    },
    // Unstocked catalog entries ready for instant RG Policy lookup & receipt auto-add demos
    {
      id: 'rg-def-10',
      sku: 'PH-METF-500',
      description: 'Metformin HCl 500mg Film-Coated Tablet 100s',
      barcode: '04800112233445',
      category: 'Pharma',
      vendor: 'Metro Pharma Distributors',
      returnPolicyText: '3 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 90,
    },
    {
      id: 'rg-def-11',
      sku: 'PH-LOSA-50',
      description: 'Losartan Potassium 50mg Tablet 30s',
      barcode: '4800223344556',
      category: 'Pharma',
      vendor: 'MedCore Supply Co.',
      returnPolicyText: '6 mos',
      pullOutDays: 180,
    },
    {
      id: 'rg-def-12',
      sku: 'NP-ALOE-250',
      description: 'Soothing Aloe Vera Skin Recovery Gel 250mL',
      barcode: '4800334455667',
      category: 'Non-Pharma',
      vendor: 'DermLab Consumer',
      returnPolicyText: '2 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 60,
    },
    {
      id: 'rg-def-13',
      sku: 'PH-ZINC-20',
      description: 'Zinc Sulfate 20mg Pediatric Oral Drops 30mL',
      barcode: '4800445566778',
      category: 'Pharma',
      vendor: 'Pacific Health Labs',
      returnPolicyText: '15 DAYS BEFORE EXPIRATION',
      pullOutDays: 15,
    },
    {
      id: 'rg-def-14',
      sku: 'NP-INF-400',
      description: 'NutriGrow Infant Formula Stage 2 Milk Powder 400g',
      barcode: '4800556677889',
      category: 'Non-Pharma',
      vendor: 'WellBev Retail Supply',
      returnPolicyText: 'MONTH OF EXPIRY',
      pullOutDays: 30,
    },
  ];
}

function seedDefaultsIfEmpty(db: DatabaseSync): void {
  const nowIso = new Date().toISOString();
  const today = getLocalTodayIso();

  const existingSettings = db.prepare('SELECT id FROM store_settings WHERE id = 1').get();
  if (!existingSettings) {
    db.prepare(
      `INSERT INTO store_settings (
        id, store_name, urgent_threshold_days, warning_threshold_days, low_stock_threshold,
        default_pull_out_lead_days, auto_pull_out_notifications, daily_summary_notifications,
        daily_summary_hour, theme
      ) VALUES (1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run('StockClock Main Pharmacy — Branch 04', 14, 45, 10, 60, 1, 1, 8, 'light');
  }

  const existingMeta = db.prepare('SELECT id FROM rg_policy_meta WHERE id = 1').get();
  if (!existingMeta) {
    const defaultEntries = getDefaultRgPolicyEntries();
    replaceRgPolicyCatalogInternal(db, 'Default_RG_Policy_2026.csv', defaultEntries, true);
  }

  const productCountRow = db.prepare('SELECT COUNT(*) as cnt FROM products').get() as { cnt: number };
  if (productCountRow.cnt > 0) return;

  const insertProd = db.prepare(
    `INSERT INTO products (id, name, barcode, sku, category, brand, supplier, notes, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const insertBatch = db.prepare(
    `INSERT INTO batches (
      id, product_id, batch_number, quantity, expiration_date, pull_out_lead_days,
      status, location_note, pulled_at, pulled_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  const seedProducts = [
    {
      id: 'prod-amox',
      name: 'Amoxicillin 500mg Capsule (Box of 100)',
      barcode: '4800100200301',
      sku: 'PH-AMOX-500',
      category: 'Pharma',
      brand: 'MedCore',
      supplier: 'Metro Pharma Distributors',
      notes: 'Dispense only with prescription. Store below 25°C away from moisture.',
      batches: [
        {
          id: 'batch-amox-1',
          batchNumber: 'AMX-2604A',
          quantity: 18,
          expirationDate: addDaysToIso(today, 34),
          pullOutLeadDays: 90,
          status: 'Active',
          locationNote: 'Rx Bay A · Shelf 2',
          pulledAt: null,
          pulledNote: null,
        },
        {
          id: 'batch-amox-2',
          batchNumber: 'AMX-2711B',
          quantity: 54,
          expirationDate: addDaysToIso(today, 310),
          pullOutLeadDays: 90,
          status: 'Active',
          locationNote: 'Backstock Cabinet 1',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-ceti',
      name: 'Cetirizine Dihydrochloride 10mg Tablet 30s',
      barcode: '4800100200302',
      sku: 'PH-CETI-10',
      category: 'Pharma',
      brand: 'AllerClear',
      supplier: 'Metro Pharma Distributors',
      notes: 'OTC antihistamine. Keep in cool, dry place.',
      batches: [
        {
          id: 'batch-ceti-1',
          batchNumber: 'CTZ-8841',
          quantity: 22,
          expirationDate: addDaysToIso(today, 42),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'OTC Aisle 1 · Rack B',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-ibup',
      name: 'Pediatric Ibuprofen 100mg/5mL Oral Suspension 100mL',
      barcode: '4800100200303',
      sku: 'PH-IBUP-100',
      category: 'Pharma',
      brand: 'PediaCalm',
      supplier: 'Pacific Health Labs',
      notes: 'Shake well before dispensing. Check tamper-evident cap.',
      batches: [
        {
          id: 'batch-ibup-1',
          batchNumber: 'IBU-9920X',
          quantity: 11,
          expirationDate: addDaysToIso(today, -4),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'Pediatric Counter · Row 1',
          pulledAt: null,
          pulledNote: null,
        },
        {
          id: 'batch-ibup-2',
          batchNumber: 'IBU-2709C',
          quantity: 30,
          expirationDate: addDaysToIso(today, 225),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'Pediatric Counter · Row 2',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-vitd',
      name: 'Cholecalciferol Vitamin D3 1000 IU Softgel 60s',
      barcode: '4800100200305',
      sku: 'PH-VITD-1000',
      category: 'Pharma',
      brand: 'VitalWell',
      supplier: 'VitalWell Nutrition',
      notes: 'Keep bottle tightly closed, away from direct sunlight.',
      batches: [
        {
          id: 'batch-vitd-1',
          batchNumber: '',
          quantity: 14,
          expirationDate: addDaysToIso(today, 16),
          pullOutLeadDays: 30,
          status: 'Active',
          locationNote: 'Vitamins Wall · Tier 3',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-omep',
      name: 'Omeprazole 20mg Delayed-Release Capsule 28s',
      barcode: '4800100200304',
      sku: 'PH-OMEP-20',
      category: 'Pharma',
      brand: 'GastroEase',
      supplier: 'MedCore Supply Co.',
      notes: 'Do not crush capsules. Returnable 2 months prior to expiration.',
      batches: [
        {
          id: 'batch-omep-1',
          batchNumber: 'OMP-4410',
          quantity: 27,
          expirationDate: addDaysToIso(today, 69),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'OTC Aisle 2 · Digestive',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-spf',
      name: 'DermShield Daily UV Sunscreen Lotion SPF50+ 100mL',
      barcode: '8809100200401',
      sku: 'NP-SPF-50',
      category: 'Non-Pharma',
      brand: 'DermShield',
      supplier: 'DermLab Consumer',
      notes: 'Front-of-store skincare display. Avoid high heat near window.',
      batches: [
        {
          id: 'batch-spf-1',
          batchNumber: '',
          quantity: 19,
          expirationDate: addDaysToIso(today, 71),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'Skincare Gondola · Endcap 2',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-elec',
      name: 'HydraPlus Electrolyte Oral Powder Lemon 10s',
      barcode: '8809100200402',
      sku: 'NP-ELEC-LM',
      category: 'Non-Pharma',
      brand: 'HydraPlus',
      supplier: 'WellBev Retail Supply',
      notes: 'Keep cartons dry. Inspect sachets for clumping.',
      batches: [
        {
          id: 'batch-elec-1',
          batchNumber: 'HYD-2612',
          quantity: 8,
          expirationDate: addDaysToIso(today, 0),
          pullOutLeadDays: 30,
          status: 'Active',
          locationNote: 'Wellness Aisle 4 · Shelf 1',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-insulin-needles',
      name: 'UltraFine Insulin Pen Needles 32G 4mm (100s)',
      barcode: '4800100200399',
      sku: 'PH-PEN-32G',
      category: 'Pharma',
      brand: 'CarePoint',
      supplier: 'MedCore Supply Co.',
      notes: 'Diabetes care essentials. Reorder when active count drops below 10 boxes.',
      batches: [
        {
          id: 'batch-needles-1',
          batchNumber: 'CP-32098',
          quantity: 6,
          expirationDate: addDaysToIso(today, 260),
          pullOutLeadDays: 60,
          status: 'Active',
          locationNote: 'Diabetes Counter · Drawer B',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-probe-covers',
      name: 'Digital Ear Thermometer Probe Covers (40s)',
      barcode: '8809100200488',
      sku: 'NP-PRB-40',
      category: 'Non-Pharma',
      brand: 'ThermoGuard',
      supplier: 'Pacific Health Labs',
      notes: 'Disposable medical accessory. Store in original sealed carton.',
      batches: [
        {
          id: 'batch-probe-1',
          batchNumber: '',
          quantity: 5,
          expirationDate: addDaysToIso(today, 310),
          pullOutLeadDays: 30,
          status: 'Active',
          locationNote: 'Home Diagnostics · Peg 4',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-vitc',
      name: 'Ascorbic Acid Vitamin C 500mg Capsule 100s',
      barcode: '4800100200306',
      sku: 'PH-VITC-500',
      category: 'Pharma',
      brand: 'VitalWell',
      supplier: 'VitalWell Nutrition',
      notes: 'Fast-moving daily immunity item. Keep below 30°C.',
      batches: [
        {
          id: 'batch-vitc-1',
          batchNumber: 'VC-2708M',
          quantity: 64,
          expirationDate: addDaysToIso(today, 320),
          pullOutLeadDays: 90,
          status: 'Active',
          locationNote: 'Vitamins Wall · Tier 1',
          pulledAt: null,
          pulledNote: null,
        },
      ],
    },
    {
      id: 'prod-micellar',
      name: 'PureCalm Gentle Micellar Cleansing Water 400mL',
      barcode: '8809100200403',
      sku: 'NP-MICE-400',
      category: 'Non-Pharma',
      brand: 'PureCalm',
      supplier: 'DermLab Consumer',
      notes: 'Fragrance-free cleanser. Upright storage only.',
      batches: [
        {
          id: 'batch-mice-1',
          batchNumber: 'PC-5192',
          quantity: 38,
          expirationDate: addDaysToIso(today, 295),
          pullOutLeadDays: 90,
          status: 'Active',
          locationNote: 'Skincare Gondola · Shelf 3',
          pulledAt: null,
          pulledNote: null,
        },
        {
          id: 'batch-mice-2',
          batchNumber: 'PC-4018',
          quantity: 9,
          expirationDate: addDaysToIso(today, 25),
          pullOutLeadDays: 90,
          status: 'Pulled',
          locationNote: 'Quarantine Bin Q-2',
          pulledAt: addDaysToIso(today, -1),
          pulledNote: `Quarantined on ${addDaysToIso(today, -1)} — Scheduled RG pull-out`,
        },
      ],
    },
  ];

  db.exec('BEGIN');
  try {
    for (const p of seedProducts) {
      insertProd.run(
        p.id,
        p.name,
        p.barcode,
        p.sku,
        p.category,
        p.brand,
        p.supplier,
        p.notes,
        nowIso,
        nowIso
      );
      for (const b of p.batches) {
        insertBatch.run(
          b.id,
          p.id,
          b.batchNumber,
          b.quantity,
          b.expirationDate,
          b.pullOutLeadDays,
          b.status,
          b.locationNote,
          b.pulledAt,
          b.pulledNote,
          nowIso,
          nowIso
        );
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

function replaceRgPolicyCatalogInternal(
  db: DatabaseSync,
  filename: string,
  entries: RgPolicyEntry[],
  isDefault: boolean
): RgPolicyMeta {
  const uploadedAt = new Date().toISOString();
  db.exec('BEGIN');
  try {
    db.prepare('DELETE FROM rg_policy_entries').run();
    const insertEntry = db.prepare(
      `INSERT INTO rg_policy_entries (id, sku, description, barcode, category, vendor, return_policy_text, pull_out_days)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    );
    const usedIds = new Set<string>();
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      let id = e.id || `rg-${i + 1}`;
      if (usedIds.has(id)) {
        id = `${id}-${i + 1}`;
      }
      usedIds.add(id);
      insertEntry.run(
        id,
        String(e.sku || `SKU-${i + 1}`).trim(),
        String(e.description || '').trim(),
        normalizeCode(e.barcode || ''),
        normalizeCategory(e.category),
        String(e.vendor || '').trim(),
        String(e.returnPolicyText || '').trim(),
        clampLeadDays(e.pullOutDays)
      );
    }

    db.prepare(
      `INSERT INTO rg_policy_meta (id, filename, uploaded_at, is_default, row_count)
       VALUES (1, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         filename = excluded.filename,
         uploaded_at = excluded.uploaded_at,
         is_default = excluded.is_default,
         row_count = excluded.row_count`
    ).run(filename, uploadedAt, isDefault ? 1 : 0, entries.length);

    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }

  return {
    filename,
    uploadedAt,
    isDefault,
    rowCount: entries.length,
  };
}

export function getBootstrapData(): BootstrapPayload {
  const db = getDb();
  const productRows = db
    .prepare('SELECT * FROM products ORDER BY updated_at DESC, name ASC')
    .all() as Array<Record<string, unknown>>;
  const batchRows = db
    .prepare('SELECT * FROM batches ORDER BY expiration_date ASC')
    .all() as Array<Record<string, unknown>>;

  const batchesByProduct = new Map<string, Batch[]>();
  for (const row of batchRows) {
    const batch: Batch = {
      id: String(row.id),
      productId: String(row.product_id),
      batchNumber: String(row.batch_number ?? ''),
      quantity: Number(row.quantity ?? 0),
      expirationDate: String(row.expiration_date),
      pullOutLeadDays: Number(row.pull_out_lead_days ?? 60),
      status: String(row.status) as BatchRecordStatus,
      locationNote: String(row.location_note ?? ''),
      pulledAt: row.pulled_at ? String(row.pulled_at) : null,
      pulledNote: row.pulled_note ? String(row.pulled_note) : null,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
    };
    const arr = batchesByProduct.get(batch.productId) ?? [];
    arr.push(batch);
    batchesByProduct.set(batch.productId, arr);
  }

  const products: Product[] = productRows.map((row) => ({
    id: String(row.id),
    name: String(row.name),
    barcode: String(row.barcode ?? ''),
    sku: String(row.sku),
    category: String(row.category) as ProductCategory,
    brand: String(row.brand ?? ''),
    supplier: String(row.supplier ?? ''),
    notes: String(row.notes ?? ''),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
    batches: batchesByProduct.get(String(row.id)) ?? [],
  }));

  const sRow = db.prepare('SELECT * FROM store_settings WHERE id = 1').get() as Record<string, unknown>;
  const settings: StoreSettings = {
    storeName: String(sRow.store_name),
    urgentThresholdDays: Number(sRow.urgent_threshold_days),
    warningThresholdDays: Number(sRow.warning_threshold_days),
    lowStockThreshold: Number(sRow.low_stock_threshold),
    defaultPullOutLeadDays: Number(sRow.default_pull_out_lead_days),
    autoPullOutNotifications: Boolean(sRow.auto_pull_out_notifications),
    dailySummaryNotifications: Boolean(sRow.daily_summary_notifications),
    dailySummaryHour: Number(sRow.daily_summary_hour),
    theme: String(sRow.theme) as AppTheme,
  };

  const metaRow = db.prepare('SELECT * FROM rg_policy_meta WHERE id = 1').get() as Record<string, unknown>;
  const rgPolicyMeta: RgPolicyMeta = {
    filename: String(metaRow.filename),
    uploadedAt: String(metaRow.uploaded_at),
    isDefault: Boolean(metaRow.is_default),
    rowCount: Number(metaRow.row_count),
  };

  const entryRows = db.prepare('SELECT * FROM rg_policy_entries ORDER BY description ASC').all() as Array<
    Record<string, unknown>
  >;
  const rgPolicyEntries: RgPolicyEntry[] = entryRows.map((row) => ({
    id: String(row.id),
    sku: String(row.sku),
    description: String(row.description),
    barcode: String(row.barcode ?? ''),
    category: String(row.category) as ProductCategory,
    vendor: String(row.vendor ?? ''),
    returnPolicyText: String(row.return_policy_text ?? ''),
    pullOutDays: Number(row.pull_out_days ?? 60),
  }));

  return { products, settings, rgPolicyMeta, rgPolicyEntries };
}

export interface CreateProductInput {
  name: string;
  barcode?: string;
  sku: string;
  category: ProductCategory;
  brand?: string;
  supplier?: string;
  notes?: string;
  initialBatch?: {
    batchNumber?: string;
    quantity: number;
    expirationDate: string;
    pullOutLeadDays: number;
    locationNote?: string;
  };
}

export function createProduct(input: CreateProductInput): Product {
  const db = getDb();
  const name = String(input.name ?? '').trim();
  const sku = String(input.sku ?? '').trim();
  if (!name) throw new Error('Product name is required.');
  if (!sku) throw new Error('SKU is required.');
  const category: ProductCategory = input.category === 'Pharma' ? 'Pharma' : 'Non-Pharma';
  const barcode = String(input.barcode ?? '').trim();
  const brand = String(input.brand ?? '').trim();
  const supplier = String(input.supplier ?? '').trim();
  const notes = String(input.notes ?? '').trim();

  const id = `prod-${crypto.randomUUID().slice(0, 8)}`;
  const nowIso = new Date().toISOString();

  db.exec('BEGIN');
  try {
    db.prepare(
      `INSERT INTO products (id, name, barcode, sku, category, brand, supplier, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(id, name, barcode, sku, category, brand, supplier, notes, nowIso, nowIso);

    const batches: Batch[] = [];
    if (input.initialBatch) {
      const b = input.initialBatch;
      if (!isValidIsoDate(b.expirationDate)) {
        throw new Error('Valid expiration date (YYYY-MM-DD) is required.');
      }
      const qty = Math.max(0, Math.round(Number(b.quantity) || 0));
      const leadDays = clampLeadDays(Number(b.pullOutLeadDays));
      const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;
      const status: BatchRecordStatus = qty === 0 ? 'Sold Out' : 'Active';
      db.prepare(
        `INSERT INTO batches (
          id, product_id, batch_number, quantity, expiration_date, pull_out_lead_days,
          status, location_note, pulled_at, pulled_note, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
      ).run(
        batchId,
        id,
        String(b.batchNumber ?? '').trim(),
        qty,
        b.expirationDate,
        leadDays,
        status,
        String(b.locationNote ?? '').trim(),
        nowIso,
        nowIso
      );
      batches.push({
        id: batchId,
        productId: id,
        batchNumber: String(b.batchNumber ?? '').trim(),
        quantity: qty,
        expirationDate: b.expirationDate,
        pullOutLeadDays: leadDays,
        status,
        locationNote: String(b.locationNote ?? '').trim(),
        pulledAt: null,
        pulledNote: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }

    db.exec('COMMIT');
    return {
      id,
      name,
      barcode,
      sku,
      category,
      brand,
      supplier,
      notes,
      createdAt: nowIso,
      updatedAt: nowIso,
      batches,
    };
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function updateProduct(
  id: string,
  input: Partial<Omit<CreateProductInput, 'initialBatch'>>
): Product {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id) as
    | Record<string, unknown>
    | undefined;
  if (!existing) throw new Error('Product not found.');

  const name = String(input.name ?? existing.name).trim();
  const sku = String(input.sku ?? existing.sku).trim();
  if (!name) throw new Error('Product name is required.');
  if (!sku) throw new Error('SKU is required.');

  const category: ProductCategory =
    (input.category ?? existing.category) === 'Pharma' ? 'Pharma' : 'Non-Pharma';
  const barcode = String(input.barcode ?? existing.barcode ?? '').trim();
  const brand = String(input.brand ?? existing.brand ?? '').trim();
  const supplier = String(input.supplier ?? existing.supplier ?? '').trim();
  const notes = String(input.notes ?? existing.notes ?? '').trim();
  const nowIso = new Date().toISOString();

  db.prepare(
    `UPDATE products
     SET name = ?, barcode = ?, sku = ?, category = ?, brand = ?, supplier = ?, notes = ?, updated_at = ?
     WHERE id = ?`
  ).run(name, barcode, sku, category, brand, supplier, notes, nowIso, id);

  const payload = getBootstrapData();
  const updated = payload.products.find((p) => p.id === id);
  if (!updated) throw new Error('Product not found after update.');
  return updated;
}

export function deleteProduct(id: string): void {
  const db = getDb();
  const res = db.prepare('DELETE FROM products WHERE id = ?').run(id);
  if (res.changes === 0) throw new Error('Product not found.');
}

export interface BatchInput {
  batchNumber?: string;
  quantity: number;
  expirationDate: string;
  pullOutLeadDays: number;
  status?: BatchRecordStatus;
  locationNote?: string;
}

export function createBatch(productId: string, input: BatchInput): Batch {
  const db = getDb();
  const prod = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
  if (!prod) throw new Error('Product not found.');
  if (!isValidIsoDate(input.expirationDate)) {
    throw new Error('Valid expiration date (YYYY-MM-DD) is required.');
  }

  const qty = Math.max(0, Math.round(Number(input.quantity) || 0));
  const leadDays = clampLeadDays(Number(input.pullOutLeadDays));
  const status: BatchRecordStatus =
    input.status === 'Pulled'
      ? 'Pulled'
      : input.status === 'Sold Out' || qty === 0
      ? 'Sold Out'
      : 'Active';
  const batchNumber = String(input.batchNumber ?? '').trim();
  const locationNote = String(input.locationNote ?? '').trim();
  const nowIso = new Date().toISOString();
  const batchId = `batch-${crypto.randomUUID().slice(0, 8)}`;

  db.prepare(
    `INSERT INTO batches (
      id, product_id, batch_number, quantity, expiration_date, pull_out_lead_days,
      status, location_note, pulled_at, pulled_note, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?)`
  ).run(
    batchId,
    productId,
    batchNumber,
    qty,
    input.expirationDate,
    leadDays,
    status,
    locationNote,
    nowIso,
    nowIso
  );

  db.prepare('UPDATE products SET updated_at = ? WHERE id = ?').run(nowIso, productId);

  return {
    id: batchId,
    productId,
    batchNumber,
    quantity: qty,
    expirationDate: input.expirationDate,
    pullOutLeadDays: leadDays,
    status,
    locationNote,
    pulledAt: null,
    pulledNote: null,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}

export function updateBatch(batchId: string, input: Partial<BatchInput>): Batch {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) throw new Error('Batch not found.');

  const expirationDate = String(input.expirationDate ?? existing.expiration_date);
  if (!isValidIsoDate(expirationDate)) {
    throw new Error('Valid expiration date (YYYY-MM-DD) is required.');
  }

  const quantity =
    input.quantity !== undefined
      ? Math.max(0, Math.round(Number(input.quantity) || 0))
      : Number(existing.quantity);
  const pullOutLeadDays =
    input.pullOutLeadDays !== undefined
      ? clampLeadDays(Number(input.pullOutLeadDays))
      : Number(existing.pull_out_lead_days);

  let status = (input.status ?? existing.status) as BatchRecordStatus;
  if (status !== 'Pulled') {
    status = quantity === 0 ? 'Sold Out' : 'Active';
  }

  const batchNumber =
    input.batchNumber !== undefined
      ? String(input.batchNumber).trim()
      : String(existing.batch_number ?? '');
  const locationNote =
    input.locationNote !== undefined
      ? String(input.locationNote).trim()
      : String(existing.location_note ?? '');

  const nowIso = new Date().toISOString();
  const pulledAt = status === 'Pulled' ? (existing.pulled_at ? String(existing.pulled_at) : getLocalTodayIso()) : null;
  const pulledNote = status === 'Pulled' ? (existing.pulled_note ? String(existing.pulled_note) : `Quarantined on ${getLocalTodayIso()}`) : null;

  db.prepare(
    `UPDATE batches
     SET batch_number = ?, quantity = ?, expiration_date = ?, pull_out_lead_days = ?,
         status = ?, location_note = ?, pulled_at = ?, pulled_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(
    batchNumber,
    quantity,
    expirationDate,
    pullOutLeadDays,
    status,
    locationNote,
    pulledAt,
    pulledNote,
    nowIso,
    batchId
  );

  db.prepare('UPDATE products SET updated_at = ? WHERE id = ?').run(nowIso, String(existing.product_id));

  return {
    id: batchId,
    productId: String(existing.product_id),
    batchNumber,
    quantity,
    expirationDate,
    pullOutLeadDays,
    status,
    locationNote,
    pulledAt,
    pulledNote,
    createdAt: String(existing.created_at),
    updatedAt: nowIso,
  };
}

export function pullBatchFromShelf(batchId: string, customNote?: string): Batch {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM batches WHERE id = ?').get(batchId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) throw new Error('Batch not found.');

  const today = getLocalTodayIso();
  const nowIso = new Date().toISOString();
  const note =
    customNote && customNote.trim()
      ? customNote.trim()
      : `Pulled from shelf & quarantined on ${today}`;

  db.prepare(
    `UPDATE batches
     SET status = 'Pulled', pulled_at = ?, pulled_note = ?, updated_at = ?
     WHERE id = ?`
  ).run(today, note, nowIso, batchId);

  db.prepare('UPDATE products SET updated_at = ? WHERE id = ?').run(nowIso, String(existing.product_id));

  return {
    id: batchId,
    productId: String(existing.product_id),
    batchNumber: String(existing.batch_number ?? ''),
    quantity: Number(existing.quantity),
    expirationDate: String(existing.expiration_date),
    pullOutLeadDays: Number(existing.pull_out_lead_days),
    status: 'Pulled',
    locationNote: String(existing.location_note ?? ''),
    pulledAt: today,
    pulledNote: note,
    createdAt: String(existing.created_at),
    updatedAt: nowIso,
  };
}

export function deleteBatch(batchId: string): void {
  const db = getDb();
  const existing = db.prepare('SELECT product_id FROM batches WHERE id = ?').get(batchId) as
    | { product_id: string }
    | undefined;
  if (!existing) throw new Error('Batch not found.');
  db.prepare('DELETE FROM batches WHERE id = ?').run(batchId);
  db.prepare('UPDATE products SET updated_at = ? WHERE id = ?').run(
    new Date().toISOString(),
    existing.product_id
  );
}

export function updateStoreSettings(input: Partial<StoreSettings>): StoreSettings {
  const db = getDb();
  const current = getBootstrapData().settings;

  const storeName = String(input.storeName ?? current.storeName).trim() || 'StockClock Store';
  const urgentThresholdDays = Math.max(1, Math.min(180, Math.round(Number(input.urgentThresholdDays ?? current.urgentThresholdDays) || 14)));
  const warningThresholdDays = Math.max(urgentThresholdDays, Math.min(365, Math.round(Number(input.warningThresholdDays ?? current.warningThresholdDays) || 45)));
  const lowStockThreshold = Math.max(1, Math.min(9999, Math.round(Number(input.lowStockThreshold ?? current.lowStockThreshold) || 10)));
  const defaultPullOutLeadDays = clampLeadDays(
    input.defaultPullOutLeadDays !== undefined ? Number(input.defaultPullOutLeadDays) : current.defaultPullOutLeadDays
  );
  const autoPullOutNotifications =
    input.autoPullOutNotifications !== undefined
      ? Boolean(input.autoPullOutNotifications)
      : current.autoPullOutNotifications;
  const dailySummaryNotifications =
    input.dailySummaryNotifications !== undefined
      ? Boolean(input.dailySummaryNotifications)
      : current.dailySummaryNotifications;
  const dailySummaryHour = Math.max(0, Math.min(23, Math.round(Number(input.dailySummaryHour ?? current.dailySummaryHour) || 8)));
  const theme: AppTheme =
    input.theme === 'dark' || input.theme === 'light' || input.theme === 'system'
      ? input.theme
      : current.theme;

  db.prepare(
    `UPDATE store_settings
     SET store_name = ?, urgent_threshold_days = ?, warning_threshold_days = ?,
         low_stock_threshold = ?, default_pull_out_lead_days = ?,
         auto_pull_out_notifications = ?, daily_summary_notifications = ?,
         daily_summary_hour = ?, theme = ?
     WHERE id = 1`
  ).run(
    storeName,
    urgentThresholdDays,
    warningThresholdDays,
    lowStockThreshold,
    defaultPullOutLeadDays,
    autoPullOutNotifications ? 1 : 0,
    dailySummaryNotifications ? 1 : 0,
    dailySummaryHour,
    theme
  );

  return {
    storeName,
    urgentThresholdDays,
    warningThresholdDays,
    lowStockThreshold,
    defaultPullOutLeadDays,
    autoPullOutNotifications,
    dailySummaryNotifications,
    dailySummaryHour,
    theme,
  };
}

export function saveRgPolicyCatalog(
  filename: string,
  entries: RgPolicyEntry[],
  isDefault = false
): { meta: RgPolicyMeta; entries: RgPolicyEntry[] } {
  const db = getDb();
  const safeFilename = path.basename(String(filename || 'RG_Policy.csv')).slice(0, 180);
  const meta = replaceRgPolicyCatalogInternal(db, safeFilename, entries, isDefault);
  const refreshed = getBootstrapData();
  return { meta, entries: refreshed.rgPolicyEntries };
}

export function resetRgPolicyCatalog(): { meta: RgPolicyMeta; entries: RgPolicyEntry[] } {
  const defaults = getDefaultRgPolicyEntries();
  return saveRgPolicyCatalog('Default_RG_Policy_2026.csv', defaults, true);
}
