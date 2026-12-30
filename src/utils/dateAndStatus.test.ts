import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculatePullOutDate,
  computeDashboardSummary,
  daysBetweenIso,
  evaluateBatch,
  evaluateProduct,
  isValidIsoDate,
} from './dateAndStatus.ts';
import type { Batch, Product, StoreSettings } from '../types.ts';

const baseSettings: StoreSettings = {
  storeName: 'StockClock Test Pharmacy',
  urgentThresholdDays: 14,
  warningThresholdDays: 45,
  lowStockThreshold: 10,
  defaultPullOutLeadDays: 60,
  autoPullOutNotifications: true,
  dailySummaryNotifications: true,
  dailySummaryHour: 8,
  theme: 'light',
};

function makeProduct(batches: Batch[]): Product {
  return {
    id: 'prod-1',
    name: 'Amoxicillin 500mg Capsule',
    barcode: '4800123456789',
    sku: 'PH-AMOX-500',
    category: 'Pharma',
    brand: 'MedCore',
    supplier: 'Metro Pharma Dist.',
    notes: 'Store below 25C',
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    batches,
  };
}

function makeBatch(overrides: Partial<Batch>): Batch {
  return {
    id: 'b-1',
    productId: 'prod-1',
    batchNumber: '',
    quantity: 25,
    expirationDate: '2027-06-30',
    pullOutLeadDays: 60,
    status: 'Active',
    locationNote: 'Aisle 2',
    pulledAt: null,
    pulledNote: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
    ...overrides,
  };
}

test('date validation and pull-out date calculation', () => {
  assert.equal(isValidIsoDate('2026-12-30'), true);
  assert.equal(isValidIsoDate('2026-02-30'), false);
  assert.equal(calculatePullOutDate('2027-03-01', 60), '2026-12-31');
  assert.equal(calculatePullOutDate('2027-01-15', 15), '2026-12-31');
  assert.equal(daysBetweenIso('2026-12-30', '2027-01-09'), 10);
  assert.equal(daysBetweenIso('2026-12-30', '2026-12-25'), -5);
});

test('evaluateBatch correctly classifies Expired, Pull-Out Due, Expiring Soon, Low Stock, In Stock, Pulled', () => {
  const today = '2026-12-30';
  const prod = makeProduct([]);

  const expired = evaluateBatch(
    makeBatch({ expirationDate: '2026-12-28', pullOutLeadDays: 30 }),
    prod,
    baseSettings,
    today
  );
  assert.equal(expired.state, 'Expired');
  assert.equal(expired.daysUntilExpiry, -2);

  const pullOutDue = evaluateBatch(
    makeBatch({ expirationDate: '2027-02-15', pullOutLeadDays: 60 }),
    prod,
    baseSettings,
    today
  );
  assert.equal(pullOutDue.state, 'Pull-Out Due');
  assert.equal(pullOutDue.pullOutDate, '2026-12-17');
  assert.equal(pullOutDue.isPullOutDue, true);

  const expiringSoon = evaluateBatch(
    makeBatch({ expirationDate: '2027-03-10', pullOutLeadDays: 60 }),
    prod,
    baseSettings,
    today
  );
  assert.equal(expiringSoon.state, 'Expiring Soon');

  const lowStock = evaluateBatch(
    makeBatch({ quantity: 6, expirationDate: '2027-12-30', pullOutLeadDays: 30 }),
    prod,
    baseSettings,
    today
  );
  assert.equal(lowStock.state, 'Low Stock');

  const inStock = evaluateBatch(
    makeBatch({ quantity: 40, expirationDate: '2027-12-30', pullOutLeadDays: 30 }),
    prod,
    baseSettings,
    today
  );
  assert.equal(inStock.state, 'In Stock');

  const pulled = evaluateBatch(
    makeBatch({ status: 'Pulled', pulledAt: '2026-12-29', pulledNote: 'Quarantined' }),
    prod,
    baseSettings,
    today
  );
  assert.equal(pulled.state, 'Pulled');
});

test('evaluateProduct and computeDashboardSummary prioritize worst active batch state', () => {
  const today = '2026-12-30';
  const product = makeProduct([
    makeBatch({ id: 'b1', quantity: 10, expirationDate: '2026-12-20', pullOutLeadDays: 30 }),
    makeBatch({ id: 'b2', quantity: 30, expirationDate: '2027-12-20', pullOutLeadDays: 60 }),
    makeBatch({ id: 'b3', quantity: 12, status: 'Pulled', expirationDate: '2027-01-10', pullOutLeadDays: 60 }),
  ]);

  const evalProd = evaluateProduct(product, baseSettings, today);
  assert.equal(evalProd.primaryState, 'Expired');
  assert.equal(evalProd.hasExpired, true);
  assert.equal(evalProd.totalActiveUnits, 40);

  const summary = computeDashboardSummary([product], baseSettings, today);
  assert.equal(summary.counts.expired, 1);
  assert.equal(summary.counts.inStock, 1);
  assert.equal(summary.counts.pulled, 1);
  assert.equal(summary.counts.totalActiveUnits, 40);
});
