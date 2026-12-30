import test from 'node:test';
import assert from 'node:assert/strict';
import {
  detectHeaderColumns,
  isReceiptRowReadyForAutoAdd,
  matchRgPolicyByBarcodeOrSku,
  matchRgPolicyForReceiptRow,
  parseCsvRows,
  parsePolicyTable,
  parseReturnPolicyDays,
} from './rgPolicyParser.ts';
import type { ReceiptRow, RgPolicyEntry } from '../types.ts';

test('parseReturnPolicyDays parses natural return policy rules accurately', () => {
  assert.equal(parseReturnPolicyDays('2 MONTHS BEFORE EXPIRATION DATE'), 60);
  assert.equal(parseReturnPolicyDays('6 mos'), 180);
  assert.equal(parseReturnPolicyDays('15 DAYS BEFORE EXPIRATION'), 15);
  assert.equal(parseReturnPolicyDays('MONTH OF EXPIRY'), 30);
  assert.equal(parseReturnPolicyDays('3M prior'), 90);
  assert.equal(parseReturnPolicyDays('120 days before expiry'), 120);
  assert.equal(parseReturnPolicyDays('4 weeks before'), 28);
  assert.equal(parseReturnPolicyDays('1 year before'), 365);
});

test('detectHeaderColumns and parsePolicyTable dynamically detect CSV/Excel columns', () => {
  const csv = [
    'Item Code,Product Name,UPC/EAN,Department,Vendor,Return Policy',
    'PH-001,"Paracetamol 500mg Tablet, 100s",04800112233445,Pharma,Unilab Dist.,3 MONTHS BEFORE EXPIRATION DATE',
    'NP-002,"HydraCare Daily Sunscreen SPF50",8809123456789,Personal Care,DermLab,60 DAYS BEFORE EXPIRY',
  ].join('\n');

  const matrix = parseCsvRows(csv);
  const cols = detectHeaderColumns(matrix[0]);
  assert.equal(cols.sku, 0);
  assert.equal(cols.description, 1);
  assert.equal(cols.barcode, 2);
  assert.equal(cols.category, 3);
  assert.equal(cols.vendor, 4);
  assert.equal(cols.returnPolicy, 5);

  const entries = parsePolicyTable(matrix);
  assert.equal(entries.length, 2);
  assert.equal(entries[0].pullOutDays, 90);
  assert.equal(entries[0].category, 'Pharma');
  assert.equal(entries[1].pullOutDays, 60);
  assert.equal(entries[1].category, 'Non-Pharma');
});

test('matchRgPolicyByBarcodeOrSku matches exact, leading-zero-trimmed barcode, and SKU', () => {
  const entries: RgPolicyEntry[] = [
    {
      id: 'rg-1',
      sku: 'PH-CET-10',
      description: 'Cetirizine 10mg Tablet 30s',
      barcode: '00480055566677',
      category: 'Pharma',
      vendor: 'Metro Pharma',
      returnPolicyText: '4 MONTHS BEFORE EXPIRATION DATE',
      pullOutDays: 120,
    },
  ];

  assert.equal(matchRgPolicyByBarcodeOrSku('00480055566677', entries)?.matchType, 'exact-barcode');
  assert.equal(matchRgPolicyByBarcodeOrSku('480055566677', entries)?.matchType, 'trimmed-barcode');
  assert.equal(matchRgPolicyByBarcodeOrSku('ph-cet-10', entries)?.matchType, 'sku');
  assert.equal(matchRgPolicyByBarcodeOrSku('999999999999', entries), null);
});

test('matchRgPolicyForReceiptRow matches description tokens and isReceiptRowReadyForAutoAdd ignores optional batch', () => {
  const entries: RgPolicyEntry[] = [
    {
      id: 'rg-1',
      sku: 'PH-VITC-500',
      description: 'Ascorbic Acid Vitamin C 500mg Capsule 100s',
      barcode: '4800987654321',
      category: 'Pharma',
      vendor: 'HealthLine',
      returnPolicyText: '3 MONTHS BEFORE EXPIRATION',
      pullOutDays: 90,
    },
  ];

  const descMatch = matchRgPolicyForReceiptRow('', 'Ascorbic Acid Vitamin C 500mg Capsule', entries);
  assert.equal(descMatch?.matchType, 'description');
  assert.equal(descMatch?.entry.pullOutDays, 90);

  const readyRowWithoutBatch: ReceiptRow = {
    id: 'row-1',
    barcode: '4800987654321',
    description: 'Ascorbic Acid Vitamin C 500mg Capsule 100s',
    quantity: 24,
    batchNumber: '', // strictly optional
    expirationDate: '2027-08-15',
    matchedPolicy: entries[0],
    matchType: 'exact-barcode',
    autoAdded: false,
  };
  assert.equal(isReceiptRowReadyForAutoAdd(readyRowWithoutBatch), true);

  const missingExpiryRow: ReceiptRow = {
    ...readyRowWithoutBatch,
    expirationDate: '',
  };
  assert.equal(isReceiptRowReadyForAutoAdd(missingExpiryRow), false);
});
