import type {
  Batch,
  BatchEvaluation,
  ComputedBatchState,
  Product,
  StoreSettings,
} from '../types.ts';

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(dateStr: string): boolean {
  if (!ISO_DATE_RE.test(dateStr)) return false;
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function getLocalTodayIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIso(isoDate: string, deltaDays: number): string {
  if (!isValidIsoDate(isoDate)) return isoDate;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + Math.trunc(deltaDays)));
  const ry = dt.getUTCFullYear();
  const rm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const rd = String(dt.getUTCDate()).padStart(2, '0');
  return `${ry}-${rm}-${rd}`;
}

export function calculatePullOutDate(expirationDate: string, pullOutLeadDays: number): string {
  const clamped = Math.max(0, Math.min(365, Math.round(Number(pullOutLeadDays) || 0)));
  return addDaysToIso(expirationDate, -clamped);
}

export function daysBetweenIso(fromIso: string, toIso: string): number {
  if (!isValidIsoDate(fromIso) || !isValidIsoDate(toIso)) return 0;
  const [fy, fm, fd] = fromIso.split('-').map(Number);
  const [ty, tm, td] = toIso.split('-').map(Number);
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.round((toMs - fromMs) / 86_400_000);
}

export function formatDisplayDate(isoDate: string): string {
  if (!isValidIsoDate(isoDate)) return '—';
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.toLocaleDateString('en-US', {
    month: 'short',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function formatCountdownLabel(days: number): string {
  if (days < 0) {
    const abs = Math.abs(days);
    return abs === 1 ? '1 day ago' : `${abs} days ago`;
  }
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

export function evaluateBatch(
  batch: Batch,
  product: Product,
  settings: StoreSettings,
  todayIso: string = getLocalTodayIso()
): BatchEvaluation {
  const pullOutDate = calculatePullOutDate(batch.expirationDate, batch.pullOutLeadDays);
  const daysUntilExpiry = daysBetweenIso(todayIso, batch.expirationDate);
  const daysUntilPullOut = daysBetweenIso(todayIso, pullOutDate);

  const isPulled = batch.status === 'Pulled';
  const isSoldOut = batch.status === 'Sold Out' || (!isPulled && batch.quantity <= 0);
  const isExpired = !isPulled && !isSoldOut && daysUntilExpiry <= 0;
  const isPullOutDue = !isPulled && !isSoldOut && !isExpired && daysUntilPullOut <= 0;
  const isExpiringSoon =
    !isPulled &&
    !isSoldOut &&
    !isExpired &&
    !isPullOutDue &&
    (daysUntilExpiry <= settings.warningThresholdDays ||
      daysUntilPullOut <= settings.urgentThresholdDays);
  const isLowStock =
    !isPulled &&
    !isSoldOut &&
    !isExpired &&
    batch.quantity > 0 &&
    batch.quantity <= settings.lowStockThreshold;

  let state: ComputedBatchState;
  if (isPulled) {
    state = 'Pulled';
  } else if (isSoldOut) {
    state = 'Sold Out';
  } else if (isExpired) {
    state = 'Expired';
  } else if (isPullOutDue) {
    state = 'Pull-Out Due';
  } else if (isExpiringSoon) {
    state = 'Expiring Soon';
  } else if (isLowStock) {
    state = 'Low Stock';
  } else {
    state = 'In Stock';
  }

  const isUrgent =
    isExpired ||
    isPullOutDue ||
    (!isPulled && !isSoldOut && daysUntilExpiry <= settings.urgentThresholdDays);

  // Progress bar represents urgency toward pull-out/expiration (0% = far out, 100% = overdue/expired)
  let progressPercent = 12;
  if (isPulled) {
    progressPercent = 100;
  } else if (isExpired) {
    progressPercent = 100;
  } else if (isPullOutDue) {
    const lead = Math.max(1, batch.pullOutLeadDays || 30);
    const elapsedInPullWindow = lead - daysUntilExpiry;
    progressPercent = Math.max(78, Math.min(99, Math.round((elapsedInPullWindow / lead) * 100)));
  } else {
    const horizon = Math.max(90, settings.warningThresholdDays * 2, batch.pullOutLeadDays + 60);
    const ratio = 1 - Math.min(1, Math.max(0, daysUntilPullOut / horizon));
    progressPercent = Math.max(8, Math.min(75, Math.round(ratio * 75)));
  }

  return {
    batch,
    product,
    state,
    pullOutDate,
    daysUntilExpiry,
    daysUntilPullOut,
    isPullOutDue,
    isExpired,
    isExpiringSoon,
    isLowStock,
    isUrgent,
    progressPercent,
  };
}

const STATE_PRIORITY: Record<ComputedBatchState, number> = {
  Expired: 1,
  'Pull-Out Due': 2,
  'Expiring Soon': 3,
  'Low Stock': 4,
  'Sold Out': 5,
  'In Stock': 6,
  Pulled: 7,
};

export interface ProductEvaluation {
  product: Product;
  evaluations: BatchEvaluation[];
  activeEvaluations: BatchEvaluation[];
  primaryState: ComputedBatchState;
  nearestBatch: BatchEvaluation | null;
  totalActiveUnits: number;
  hasExpired: boolean;
  hasPullOutDue: boolean;
}

export function evaluateProduct(
  product: Product,
  settings: StoreSettings,
  todayIso: string = getLocalTodayIso()
): ProductEvaluation {
  const evaluations = product.batches
    .map((b) => evaluateBatch(b, product, settings, todayIso))
    .sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);

  const activeEvaluations = evaluations.filter(
    (ev) => ev.batch.status === 'Active' && ev.batch.quantity > 0
  );

  const totalActiveUnits = activeEvaluations.reduce((sum, ev) => sum + ev.batch.quantity, 0);
  const hasExpired = activeEvaluations.some((ev) => ev.state === 'Expired');
  const hasPullOutDue = activeEvaluations.some((ev) => ev.state === 'Pull-Out Due');

  let primaryState: ComputedBatchState = 'Sold Out';
  if (evaluations.length === 0) {
    primaryState = 'Sold Out';
  } else if (activeEvaluations.length > 0) {
    const sortedBySeverity = [...activeEvaluations].sort(
      (a, b) => STATE_PRIORITY[a.state] - STATE_PRIORITY[b.state]
    );
    primaryState = sortedBySeverity[0].state;
    if (primaryState === 'In Stock' && totalActiveUnits <= settings.lowStockThreshold) {
      primaryState = 'Low Stock';
    }
  } else if (evaluations.every((ev) => ev.state === 'Pulled')) {
    primaryState = 'Pulled';
  } else {
    primaryState = 'Sold Out';
  }

  const nearestBatch = activeEvaluations[0] ?? evaluations[0] ?? null;

  return {
    product,
    evaluations,
    activeEvaluations,
    primaryState,
    nearestBatch,
    totalActiveUnits,
    hasExpired,
    hasPullOutDue,
  };
}

export interface DashboardSummary {
  counts: {
    pullOutDue: number;
    expired: number;
    expiringSoon: number;
    lowStock: number;
    inStock: number;
    pulled: number;
    soldOut: number;
    totalBatches: number;
    totalProducts: number;
    totalActiveUnits: number;
  };
  lists: {
    pullOutDue: BatchEvaluation[];
    expiredOrOut: BatchEvaluation[];
    expiringSoon: BatchEvaluation[];
    lowStock: BatchEvaluation[];
    pulled: BatchEvaluation[];
    expiringToday: BatchEvaluation[];
  };
}

export function computeDashboardSummary(
  products: Product[],
  settings: StoreSettings,
  todayIso: string = getLocalTodayIso()
): DashboardSummary {
  const allEvals: BatchEvaluation[] = [];
  for (const product of products) {
    for (const batch of product.batches) {
      allEvals.push(evaluateBatch(batch, product, settings, todayIso));
    }
  }

  const byUrgency = (a: BatchEvaluation, b: BatchEvaluation) =>
    a.daysUntilPullOut - b.daysUntilPullOut || a.daysUntilExpiry - b.daysUntilExpiry;

  const pullOutDue = allEvals.filter((e) => e.state === 'Pull-Out Due').sort(byUrgency);
  const expired = allEvals.filter((e) => e.state === 'Expired').sort((a, b) => a.daysUntilExpiry - b.daysUntilExpiry);
  const soldOut = allEvals.filter((e) => e.state === 'Sold Out');
  const expiredOrOut = [...expired, ...soldOut];
  const expiringSoon = allEvals.filter((e) => e.state === 'Expiring Soon').sort(byUrgency);
  const lowStock = allEvals
    .filter((e) => e.isLowStock)
    .sort((a, b) => a.batch.quantity - b.batch.quantity);
  const inStock = allEvals.filter((e) => e.state === 'In Stock');
  const pulled = allEvals
    .filter((e) => e.state === 'Pulled')
    .sort((a, b) => (b.batch.pulledAt ?? '').localeCompare(a.batch.pulledAt ?? ''));
  const expiringToday = allEvals.filter(
    (e) => e.batch.status === 'Active' && e.batch.quantity > 0 && e.daysUntilExpiry === 0
  );

  const totalActiveUnits = allEvals
    .filter((e) => e.batch.status === 'Active' && e.batch.quantity > 0)
    .reduce((sum, e) => sum + e.batch.quantity, 0);

  return {
    counts: {
      pullOutDue: pullOutDue.length,
      expired: expired.length,
      expiringSoon: expiringSoon.length,
      lowStock: lowStock.length,
      inStock: inStock.length,
      pulled: pulled.length,
      soldOut: soldOut.length,
      totalBatches: allEvals.length,
      totalProducts: products.length,
      totalActiveUnits,
    },
    lists: {
      pullOutDue,
      expiredOrOut,
      expiringSoon,
      lowStock,
      pulled,
      expiringToday,
    },
  };
}
