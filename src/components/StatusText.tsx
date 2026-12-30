import {
  AlertOctagon,
  Archive,
  CheckCircle2,
  Clock,
  PackageMinus,
  PackageX,
  Timer,
} from 'lucide-react';
import type { ComputedBatchState } from '../types.ts';

export function getStatusColorClasses(state: ComputedBatchState): {
  text: string;
  bar: string;
  subtleSurface: string;
  border: string;
} {
  switch (state) {
    case 'Expired':
      return {
        text: 'text-red-600 dark:text-red-400',
        bar: 'bg-red-500 dark:bg-red-400',
        subtleSurface: 'bg-red-50/85 dark:bg-red-950/35',
        border: 'border-red-200/80 dark:border-red-900/60',
      };
    case 'Pull-Out Due':
      return {
        text: 'text-orange-600 dark:text-orange-400',
        bar: 'bg-orange-500 dark:bg-orange-400',
        subtleSurface: 'bg-orange-50/85 dark:bg-orange-950/35',
        border: 'border-orange-200/80 dark:border-orange-900/60',
      };
    case 'Expiring Soon':
      return {
        text: 'text-amber-600 dark:text-amber-400',
        bar: 'bg-amber-500 dark:bg-amber-400',
        subtleSurface: 'bg-amber-50/80 dark:bg-amber-950/30',
        border: 'border-amber-200/80 dark:border-amber-900/60',
      };
    case 'Low Stock':
      return {
        text: 'text-yellow-700 dark:text-yellow-400',
        bar: 'bg-yellow-500 dark:bg-yellow-400',
        subtleSurface: 'bg-yellow-50/80 dark:bg-yellow-950/30',
        border: 'border-yellow-200/80 dark:border-yellow-900/60',
      };
    case 'In Stock':
      return {
        text: 'text-emerald-700 dark:text-emerald-400',
        bar: 'bg-emerald-500 dark:bg-emerald-400',
        subtleSurface: 'bg-emerald-50/80 dark:bg-emerald-950/30',
        border: 'border-emerald-200/80 dark:border-emerald-900/60',
      };
    case 'Sold Out':
      return {
        text: 'text-red-700 dark:text-red-400',
        bar: 'bg-red-400 dark:bg-red-500',
        subtleSurface: 'bg-red-50/70 dark:bg-red-950/25',
        border: 'border-red-200/70 dark:border-red-900/50',
      };
    case 'Pulled':
    default:
      return {
        text: 'text-slate-600 dark:text-slate-400',
        bar: 'bg-slate-400 dark:bg-slate-500',
        subtleSurface: 'bg-slate-100/80 dark:bg-slate-800/50',
        border: 'border-slate-200/80 dark:border-slate-700/60',
      };
  }
}

export function StatusLabel({
  state,
  className = '',
}: {
  state: ComputedBatchState;
  className?: string;
}) {
  const colors = getStatusColorClasses(state);
  const Icon =
    state === 'Expired'
      ? AlertOctagon
      : state === 'Pull-Out Due'
      ? Timer
      : state === 'Expiring Soon'
      ? Clock
      : state === 'Low Stock'
      ? PackageMinus
      : state === 'Sold Out'
      ? PackageX
      : state === 'Pulled'
      ? Archive
      : CheckCircle2;

  return (
    <span
      className={`inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap shrink-0 ${colors.text} ${className}`}
    >
      <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{state}</span>
    </span>
  );
}
