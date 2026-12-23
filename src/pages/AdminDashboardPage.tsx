import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ShieldAlert, Loader2, GitBranch, RefreshCw } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { emitDataUpdated, subscribeDataUpdated } from '../lib/events.ts';
import { formatResolutionDuration } from '../lib/workUpdates.ts';
import { LeafletMap } from '../components/LeafletMap.tsx';
import { formatLanguage } from '../components/StatusText.tsx';

interface AdminAnalytics {
  includeDemo?: boolean;
  lastUpdatedAt?: string;
  kpis: {
    totalComplaints: number;
    liveComplaints: number;
    demoComplaints: number;
    pendingComplaints: number;
    resolvedComplaints: number;
    criticalComplaints: number;
    overdueComplaints: number;
    duplicateGroupsCount: number;
    activeEscalations: number;
    routingCorrections: number;
    approvedFeedbackCount: number;
    pendingFeedbackCount: number;
    confirmedCorrectCount: number;
    correctedVerifiedCount: number;
    verifiedRoutingTotal: number;
    unverifiedRoutingCount: number;
    routingAccuracyPct: number | null;
    routingAccuracyState: 'verified' | 'insufficient_data';
    avgResolutionHours: number | null;
    resolvedWithTimestampCount: number;
    departmentMismatchCount: number;
    workUpdatesCount: number;
  };
  departmentDistribution: Array<{ name: string; count: number }>;
  categoryDistribution: Array<{ name: string; count: number }>;
  priorityDistribution: Array<{ name: string; count: number }>;
  languageDistribution: Array<{ language: string; count: number }>;
  geoPoints: Array<{
    id: number;
    referenceNumber: string;
    title: string;
    priority: string;
    status: string;
    latitude: number;
    longitude: number;
    wardOrVillage: string | null;
    departmentName: string;
    isDemo: boolean;
  }>;
}

const PRIORITY_FILL: Record<string, string> = {
  critical: '#b91c1c',
  high: '#d97706',
  medium: '#0f766e',
  low: '#64748b',
};

export function AdminDashboardPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<AdminAnalytics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [includeDemo, setIncludeDemo] = useState(true);
  const [sweepNotice, setSweepNotice] = useState<string | null>(null);

  const load = useCallback(async (opts?: { silent?: boolean }) => {
    if (opts?.silent) {
      setRefreshing(true);
    } else {
      setLoading(true);
    }
    try {
      const res = await apiRequest<AdminAnalytics>(
        `/api/admin/analytics?includeDemo=${includeDemo ? 'true' : 'false'}`,
      );
      setData(res);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load analytics.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [includeDemo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const unsubscribe = subscribeDataUpdated(() => {
      void load({ silent: true });
    });
    const timer = window.setInterval(() => {
      if (!document.hidden) {
        void load({ silent: true });
      }
    }, 15000);
    return () => {
      unsubscribe();
      window.clearInterval(timer);
    };
  }, [load]);

  const handleRunEscalationSweep = async () => {
    setSweeping(true);
    setSweepNotice(null);
    try {
      const res = await apiRequest<{ checked: number; escalatedCount: number }>(
        '/api/admin/escalations/run',
        { method: 'POST' },
      );
      setSweepNotice(`Checked ${res.checked} overdue record(s); created ${res.escalatedCount} new escalation(s).`);
      emitDataUpdated();
      await load({ silent: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Escalation sweep failed.');
    } finally {
      setSweeping(false);
    }
  };

  if (loading && !data) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading live database analytics...</div>;
  }

  if (!data) {
    return (
      <div className="rounded-lg border border-red-200 bg-red-50 p-4 text-xs text-red-800">
        {error || 'Unable to load analytics.'}
      </div>
    );
  }

  const k = data.kpis;
  const updatedTimeLabel = data.lastUpdatedAt
    ? new Date(data.lastUpdatedAt).toLocaleTimeString('en-IN', {
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-navy-900">Administrative overview</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Live PostgreSQL analytics ({k.liveComplaints} citizen submissions · {k.demoComplaints} labeled demo records)
            {updatedTimeLabel ? (
              <span className="font-mono text-xs text-slate-400 tabular-nums ml-2">
                · Updated {updatedTimeLabel}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-slate-300 bg-white p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setIncludeDemo(true)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                includeDemo ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              All Records
            </button>
            <button
              type="button"
              onClick={() => setIncludeDemo(false)}
              className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                !includeDemo ? 'bg-navy-900 text-white' : 'text-slate-600 hover:text-navy-900'
              }`}
            >
              Live Only
            </button>
          </div>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void load({ silent: true })}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('/routing')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border border-teal-700 text-teal-800 hover:bg-teal-50 whitespace-nowrap"
          >
            <GitBranch className="h-3.5 w-3.5" />
            <span>Review {k.pendingFeedbackCount} Pending</span>
          </button>
          <button
            type="button"
            disabled={sweeping}
            onClick={handleRunEscalationSweep}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-60 whitespace-nowrap"
          >
            {sweeping ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldAlert className="h-3.5 w-3.5" />}
            <span>Run SLA Check</span>
          </button>
        </div>
      </div>

      {sweepNotice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900 font-medium">
          {sweepNotice}
        </div>
      )}

      {/* Real Database KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Total Complaints</p>
          <p className="font-mono text-2xl font-semibold text-navy-900 tabular-nums mt-1">{k.totalComplaints}</p>
          <p className="text-[11px] text-slate-500 mt-1">
            {k.pendingComplaints} pending · {k.resolvedComplaints} resolved
            {k.departmentMismatchCount > 0 ? ` · ${k.departmentMismatchCount} mismatch` : ''}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">AI Routing Accuracy</p>
          {k.routingAccuracyPct !== null ? (
            <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
              {k.routingAccuracyPct}%
            </p>
          ) : (
            <p className="text-sm font-semibold text-slate-600 mt-2">
              Insufficient verified data
            </p>
          )}
          <p className="text-[11px] text-slate-500 mt-1">
            {k.confirmedCorrectCount}/{k.verifiedRoutingTotal} verified · {k.correctedVerifiedCount} corrected · {k.unverifiedRoutingCount} unverified
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Critical & Overdue</p>
          <p className="font-mono text-2xl font-semibold text-red-700 tabular-nums mt-1">
            {k.criticalComplaints} / {k.overdueComplaints}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {k.activeEscalations} active escalation(s) · {k.workUpdatesCount} remark(s)
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-5">
          <p className="text-xs text-slate-500">Avg Resolution Time</p>
          <p className="font-mono text-2xl font-semibold text-navy-900 tabular-nums mt-1">
            {k.avgResolutionHours !== null ? formatResolutionDuration(k.avgResolutionHours) : '—'}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {k.resolvedWithTimestampCount > 0
              ? `From ${k.resolvedWithTimestampCount} resolved case(s) · ${k.duplicateGroupsCount} duplicate group(s)`
              : `No resolved cases · ${k.duplicateGroupsCount} duplicate group(s)`}
          </p>
        </div>
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Department-wise complaint distribution</h3>
          {data.departmentDistribution.length === 0 ? (
            <div className="h-72 flex items-center justify-center text-xs text-slate-500">
              No grievances recorded for this filter scope.
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.departmentDistribution} margin={{ left: -12, right: 8, bottom: 28 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-18} textAnchor="end" height={64} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Complaints" fill="#0b1f3a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Priority breakdown</h3>
          {k.totalComplaints === 0 ? (
            <div className="h-56 flex items-center justify-center text-xs text-slate-500">
              No complaints to chart yet.
            </div>
          ) : (
            <div className="h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.priorityDistribution}
                    dataKey="count"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={52}
                    outerRadius={82}
                    paddingAngle={2}
                  >
                    {data.priorityDistribution.map((entry) => (
                      <Cell key={entry.name} fill={PRIORITY_FILL[entry.name] ?? '#64748b'} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2 text-xs">
            {data.priorityDistribution.map((entry) => (
              <div key={entry.name} className="flex items-center justify-between px-2 py-1">
                <span className="capitalize text-slate-700">{entry.name}</span>
                <span className="font-mono font-semibold text-slate-900 tabular-nums">{entry.count}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Category & Language Breakdown */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Geographic complaint distribution</h3>
          <LeafletMap
            heightClass="h-80"
            markers={data.geoPoints.map((pt) => ({
              id: pt.id,
              lat: pt.latitude,
              lng: pt.longitude,
              label: `${pt.referenceNumber} · ${pt.title}`,
              sublabel: `${pt.departmentName} · ${pt.wardOrVillage ?? ''}`,
              priority: pt.priority,
              isDemo: pt.isDemo,
            }))}
            onMarkerClick={(id) => navigate(`/complaints/${id}`)}
          />
        </div>

        <div className="lg:col-span-5 rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <h3 className="text-sm font-semibold text-navy-900">Category & language breakdown</h3>
          <div className="divide-y divide-slate-200 text-xs">
            {data.categoryDistribution.length === 0 ? (
              <p className="py-4 text-slate-500">No category data for this filter scope.</p>
            ) : (
              data.categoryDistribution.map((cat) => (
                <div key={cat.name} className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-700">{cat.name}</span>
                  <span className="font-mono font-semibold text-navy-900 tabular-nums">{cat.count}</span>
                </div>
              ))
            )}
          </div>
          <div className="pt-4 border-t border-slate-200 space-y-2">
            <p className="text-xs font-semibold text-slate-700">Submission languages</p>
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-600">
              {data.languageDistribution.length === 0 ? (
                <span className="text-slate-400">None recorded</span>
              ) : (
                data.languageDistribution.map((l) => (
                  <span key={l.language}>
                    {formatLanguage(l.language)}:{' '}
                    <strong className="font-mono text-slate-900 tabular-nums">{l.count}</strong>
                  </span>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
