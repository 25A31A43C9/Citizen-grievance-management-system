import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  GitBranch,
  HelpCircle,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react';

const STATUS_LABELS: Record<string, string> = {
  submitted: 'Submitted',
  under_review: 'Under review',
  assigned: 'Assigned',
  in_progress: 'In progress',
  resolved_pending_verification: 'Awaiting citizen check',
  closed: 'Closed',
  reopened: 'Reopened',
  escalated: 'Escalated',
};

export function formatStatus(status: string): string {
  return STATUS_LABELS[status] ?? status.replace(/_/g, ' ');
}

export function StatusText({ status }: { status: string }) {
  let colorClass = 'text-slate-700';
  let Icon = Clock;

  if (status === 'closed') {
    colorClass = 'text-teal-700';
    Icon = CheckCircle2;
  } else if (status === 'resolved_pending_verification') {
    colorClass = 'text-emerald-700';
    Icon = HelpCircle;
  } else if (status === 'escalated') {
    colorClass = 'text-red-700';
    Icon = ShieldAlert;
  } else if (status === 'reopened') {
    colorClass = 'text-amber-700';
    Icon = RotateCcw;
  } else if (status === 'under_review') {
    colorClass = 'text-amber-700';
    Icon = AlertTriangle;
  } else if (status === 'in_progress') {
    colorClass = 'text-navy-700';
    Icon = Clock;
  }

  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium whitespace-nowrap ${colorClass}`}>
      <Icon className="h-3.5 w-3.5 shrink-0" />
      <span>{formatStatus(status)}</span>
    </span>
  );
}

export function PriorityText({ priority }: { priority: string }) {
  const styles: Record<string, string> = {
    critical: 'text-red-700 font-semibold',
    high: 'text-amber-700 font-semibold',
    medium: 'text-slate-700 font-medium',
    low: 'text-slate-500 font-medium',
  };
  const label = priority.charAt(0).toUpperCase() + priority.slice(1);
  return <span className={`text-xs whitespace-nowrap ${styles[priority] ?? styles.medium}`}>{label}</span>;
}

export function RoutingBasisText({ basis }: { basis: string }) {
  const map: Record<string, { label: string; color: string }> = {
    self_corrected_feedback: { label: 'Self-corrected (verified feedback)', color: 'text-teal-700' },
    officer_corrected: { label: 'Officer corrected', color: 'text-teal-700' },
    jurisdiction_mapping: { label: 'Jurisdiction rule', color: 'text-slate-700' },
    human_review: { label: 'Manual review', color: 'text-amber-700' },
    ai_model: { label: 'AI model', color: 'text-slate-600' },
  };
  const item = map[basis] ?? { label: basis, color: 'text-slate-600' };
  return (
    <span className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${item.color}`}>
      {basis === 'self_corrected_feedback' && <GitBranch className="h-3.5 w-3.5 shrink-0" />}
      <span>{item.label}</span>
    </span>
  );
}

export function formatLanguage(code: string): string {
  const langs: Record<string, string> = {
    en: 'English',
    te: 'Telugu',
    hi: 'Hindi',
    ta: 'Tamil',
    kn: 'Kannada',
    ml: 'Malayalam',
    mr: 'Marathi',
    bn: 'Bengali',
    unknown: 'Undetected',
  };
  return langs[code.toLowerCase()] ?? code.toUpperCase();
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
