import type { Department, WorkUpdateCategory } from '../types.ts';

export const DEPARTMENT_DISPLAY_ORDER = [
  'R_AND_B',
  'PANCHAYAT',
  'MUNICIPAL',
  'DRAIN',
  'WATER',
  'ELEC',
  'HEALTH',
  'EDU',
  'POLICE',
  'REVENUE',
  'AGRI',
  'TRANS',
  'WOMEN_CHILD',
  'GENERAL',
] as const;

export function sortDepartmentsByCivicOrder(departments: Department[]): Department[] {
  const rank = new Map<string, number>(DEPARTMENT_DISPLAY_ORDER.map((code, idx) => [code, idx]));
  return [...departments].sort((a, b) => {
    const ra = rank.has(a.code) ? rank.get(a.code)! : 999;
    const rb = rank.has(b.code) ? rank.get(b.code)! : 999;
    if (ra !== rb) return ra - rb;
    return a.name.localeCompare(b.name);
  });
}

export const WORK_UPDATE_CATEGORIES: Array<{
  value: WorkUpdateCategory;
  label: string;
  textClass: string;
}> = [
  { value: 'progress_update', label: 'Progress Update', textClass: 'text-teal-700' },
  { value: 'work_completed', label: 'Work Completed', textClass: 'text-emerald-700' },
  { value: 'work_not_completed', label: 'Work Not Completed', textClass: 'text-amber-700' },
  { value: 'delay_reason', label: 'Delay Reason', textClass: 'text-red-700' },
];

export const DELAY_REASON_OPTIONS = [
  'Funds not yet approved',
  'Required materials unavailable',
  'Awaiting departmental approval',
  'Staff shortage',
  'Work assigned but not started',
  'Other',
] as const;

export function formatWorkUpdateCategory(category: string): string {
  const found = WORK_UPDATE_CATEGORIES.find((c) => c.value === category);
  return found ? found.label : category.replace(/_/g, ' ');
}

export function getWorkUpdateCategoryClass(category: string): string {
  const found = WORK_UPDATE_CATEGORIES.find((c) => c.value === category);
  return found ? found.textClass : 'text-slate-700';
}

export function formatResolutionDuration(hours: number | null): string {
  if (hours === null || !Number.isFinite(hours)) return 'No resolved cases';
  if (hours >= 48) return `${(hours / 24).toFixed(1)} days`;
  return `${hours} h`;
}

export function formatShortDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}
