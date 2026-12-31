import test from 'node:test';
import assert from 'node:assert/strict';
import {
  isScannerBurst,
  lookupInventoryAndPolicy,
  shouldAutoEnterBarcode,
} from './scannerLookup.ts';
import type { Product, RgPolicyEntry } from '../types.ts';

const sampleProducts: Product[] = [
  {
    id: 'p-1',
    name: 'Amoxicillin 500mg Capsule (Box of 100)',
    barcode: '4800100200301',
    sku: 'PH-AMOX-500',
    category: 'Pharma',
    brand: 'MedCore',
    supplier: 'Metro Pharma',
    notes: 'Store below 25C',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    batches: [],
  },
];

const samplePolicies: RgPolicyEntry[] = [
  {
    id: 'rg-1',
    sku: 'PH-LOSA-50',
    description: 'Losartan Potassium 50mg Tablet 30s',
    barcode: '04800223344556',
    category: 'Pharma',
    vendor: 'MedCore Supply Co.',
    returnPolicyText: '6 mos',
    pullOutDays: 180,
  },
];

test('isScannerBurst distinguishes rapid USB scanner input from manual typing', () => {
  // Rapid scanner burst: 15ms between keystrokes
  const scannerTimes = [1000, 1015, 1030, 1044, 1060, 1075];
  assert.equal(isScannerBurst(scannerTimes), true);
  assert.equal(shouldAutoEnterBarcode('4800100200301', scannerTimes), true);

  // Human manual typing: ~220ms between keystrokes
  const manualTimes = [1000, 1220, 1450, 1690, 1910];
  assert.equal(isScannerBurst(manualTimes), false);
  assert.equal(shouldAutoEnterBarcode('4800100200301', manualTimes), false);
});

test('lookupInventoryAndPolicy supports Barcode/UPC, SKU, and Item Description modes', () => {
  // Barcode / UPC mode (exact & trimmed leading zero)
  const byBarcodeInv = lookupInventoryAndPolicy('4800100200301', 'barcode', sampleProducts, samplePolicies);
  assert.equal(byBarcodeInv.product?.id, 'p-1');
  assert.equal(byBarcodeInv.policyEntry, null);

  const byBarcodePolicy = lookupInventoryAndPolicy('4800223344556', 'barcode', sampleProducts, samplePolicies);
  assert.equal(byBarcodePolicy.product, null);
  assert.equal(byBarcodePolicy.policyEntry?.sku, 'PH-LOSA-50');

  // SKU mode
  const bySkuInv = lookupInventoryAndPolicy('PH-AMOX-500', 'sku', sampleProducts, samplePolicies);
  assert.equal(bySkuInv.product?.id, 'p-1');

  const bySkuPolicy = lookupInventoryAndPolicy('ph-losa-50', 'sku', sampleProducts, samplePolicies);
  assert.equal(bySkuPolicy.policyEntry?.id, 'rg-1');

  // Item Description mode
  const byDescInv = lookupInventoryAndPolicy('Amoxicillin 500mg', 'description', sampleProducts, samplePolicies);
  assert.equal(byDescInv.product?.id, 'p-1');
  assert.ok(byDescInv.suggestions.length >= 1);

  const byDescPolicy = lookupInventoryAndPolicy('Losartan Potassium', 'description', sampleProducts, samplePolicies);
  assert.equal(byDescPolicy.product, null);
  assert.equal(byDescPolicy.policyEntry?.id, 'rg-1');
});
