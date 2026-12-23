import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, Plus, AlertTriangle, MessageSquareText, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { subscribeDataUpdated } from '../lib/events.ts';
import { formatShortDate, formatWorkUpdateCategory, getWorkUpdateCategoryClass } from '../lib/workUpdates.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { WorkProgressPanel } from '../components/WorkProgressPanel.tsx';
import type { ComplaintItem } from '../types.ts';
import {
  formatLanguage,
  formatRelativeDate,
  PriorityText,
  RoutingBasisText,
  StatusText,
} from '../components/StatusText.tsx';

export function ComplaintsListPage() {
  const { effectiveRole, departments } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<ComplaintItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('all');
  const [priority, setPriority] = useState('all');
  const [departmentId, setDepartmentId] = useState('all');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [activeRemarkItem, setActiveRemarkItem] = useState<ComplaintItem | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const qs = new URLSearchParams();
      if (search.trim()) qs.set('search', search.trim());
      if (status !== 'all') qs.set('status', status);
      if (priority !== 'all') qs.set('priority', priority);
      if (departmentId !== 'all' && effectiveRole === 'admin') qs.set('departmentId', departmentId);
      if (overdueOnly) qs.set('overdue', 'true');
      const data = await apiRequest<{ complaints: ComplaintItem[] }>(`/api/complaints?${qs.toString()}`);
      setItems(data.complaints);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load complaints.');
    } finally {
      setLoading(false);
    }
  }, [search, status, priority, departmentId, overdueOnly, effectiveRole]);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 180);
    return () => window.clearTimeout(t);
  }, [load]);

  useEffect(() => {
    return subscribeDataUpdated(() => {
      void load();
    });
  }, [load]);

  const canAddRemarks = effectiveRole === 'officer' || effectiveRole === 'admin';

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-navy-900">
            {effectiveRole === 'citizen'
              ? 'My submitted grievances'
              : effectiveRole === 'officer'
                ? 'Assigned department queue'
                : 'All registered grievances'}
          </h2>
          <p className="text-sm text-slate-600 mt-0.5">
            {effectiveRole === 'citizen'
              ? 'Track status updates, verify completed resolutions, or reopen unresolved issues.'
              : 'Inspect AI recommendations, review multilingual transcripts, and submit routing corrections.'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => navigate('/submit')}
          className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 whitespace-nowrap shrink-0"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>File Grievance</span>
        </button>
      </div>

      {/* Filters toolbar */}
      <div className="flex flex-wrap items-center gap-3 pb-4 border-b border-slate-200">
        <div className="relative flex-1 min-w-[220px] max-w-sm">
          <Search className="h-4 w-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search reference ID, title, or ward..."
            className="w-full rounded-lg border border-slate-300 bg-white pl-9 pr-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
          />
        </div>

        <select
          value={status}
          onChange={(e) => setStatus(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
        >
          <option value="all">All statuses</option>
          <option value="submitted">Submitted</option>
          <option value="under_review">Under review</option>
          <option value="assigned">Assigned</option>
          <option value="in_progress">In progress</option>
          <option value="resolved_pending_verification">Awaiting verification</option>
          <option value="reopened">Reopened</option>
          <option value="escalated">Escalated</option>
          <option value="closed">Closed</option>
        </select>

        <select
          value={priority}
          onChange={(e) => setPriority(e.target.value)}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
        >
          <option value="all">All priorities</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
          <option value="low">Low</option>
        </select>

        {effectiveRole === 'admin' && (
          <select
            value={departmentId}
            onChange={(e) => setDepartmentId(e.target.value)}
            className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-800 focus:outline-none focus:border-teal-600"
          >
            <option value="all">All departments</option>
            {departments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
        )}

        <label className="inline-flex items-center gap-1.5 text-xs text-slate-700 cursor-pointer ml-auto">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
            className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
          />
          <span>Overdue only</span>
        </label>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* High-density data table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading grievances...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900">No grievances match this view</p>
            <p className="text-xs text-slate-500">
              Try clearing filters or submit a new complaint to see AI classification and routing in action.
            </p>
            <button
              type="button"
              onClick={() => navigate('/submit')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800"
            >
              Submit First Grievance
            </button>
          </div>
        ) : (
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Reference</th>
                <th className="py-3 px-4">Grievance</th>
                <th className="py-3 px-4 whitespace-nowrap">Department</th>
                <th className="py-3 px-4 whitespace-nowrap">Priority</th>
                <th className="py-3 px-4 whitespace-nowrap">Status</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Confidence</th>
                <th className="py-3 px-4 whitespace-nowrap">Work Progress</th>
                <th className="py-3 px-4 whitespace-nowrap text-right">Filed</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200 text-xs">
              {items.map((c) => (
                <tr
                  key={c.id}
                  onClick={() => navigate(`/complaints/${c.id}`)}
                  className="hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <td className="py-3.5 px-4 font-mono text-slate-700 whitespace-nowrap tabular-nums">
                    <div>{c.referenceNumber}</div>
                    {c.isDemo && (
                      <span className="text-[10px] font-sans text-slate-400">Demo record</span>
                    )}
                  </td>
                  <td className="py-3.5 px-4 max-w-md">
                    <div className="font-semibold text-slate-900 truncate">{c.title}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      <span>{c.categoryName ?? 'Uncategorized'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatLanguage(c.originalLanguage)}</span>
                      <span aria-hidden="true">·</span>
                      <span className="capitalize">{c.submissionChannel}</span>
                      {c.wardOrVillage && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span>{c.wardOrVillage}</span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <div className="text-slate-900 font-medium">
                      {c.assignedDepartmentName ?? 'Manual review'}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <RoutingBasisText basis={c.routingBasis} />
                      {c.departmentMismatchFlag && (
                        <>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="text-[11px] font-medium text-amber-700 inline-flex items-center gap-0.5">
                            <AlertTriangle className="h-3 w-3" /> Dept mismatch
                          </span>
                        </>
                      )}
                    </div>
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <PriorityText priority={c.priority} />
                    {c.isOverdue && (
                      <div className="text-[11px] text-red-700 inline-flex items-center gap-1 ml-2">
                        <AlertTriangle className="h-3 w-3" /> Overdue
                      </div>
                    )}
                  </td>
                  <td className="py-3.5 px-4 whitespace-nowrap">
                    <StatusText status={c.status} />
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-700 whitespace-nowrap">
                    {c.confidenceScore !== null ? `${Math.round(c.confidenceScore * 100)}%` : '—'}
                  </td>
                  <td
                    className="py-3.5 px-4 max-w-[230px]"
                    onClick={(e) => {
                      e.stopPropagation();
                      setActiveRemarkItem(c);
                    }}
                  >
                    {c.latestRemark ? (
                      <div className="space-y-0.5">
                        <div className="flex items-center gap-1.5">
                          <span className={`text-[11px] font-semibold ${getWorkUpdateCategoryClass(c.latestRemark.updateCategory)}`}>
                            {formatWorkUpdateCategory(c.latestRemark.updateCategory)}
                          </span>
                          <span aria-hidden="true" className="text-slate-300">·</span>
                          <span className="font-mono text-[10px] text-slate-500 tabular-nums">
                            {c.remarksCount ?? 1}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 truncate">
                          {c.latestRemark.delayReason
                            ? `${c.latestRemark.delayReason}: `
                            : ''}
                          {c.latestRemark.remarks}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setActiveRemarkItem(c);
                          }}
                          className="text-[11px] font-medium text-teal-700 hover:underline inline-flex items-center gap-1"
                        >
                          <MessageSquareText className="h-3 w-3" />
                          <span>
                            {canAddRemarks ? 'Update remarks' : 'View updates'}
                            {c.latestRemark.expectedCompletionDate
                              ? ` · ETA ${formatShortDate(c.latestRemark.expectedCompletionDate)}`
                              : ''}
                          </span>
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setActiveRemarkItem(c);
                        }}
                        className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-600 hover:text-teal-700"
                      >
                        <MessageSquareText className="h-3.5 w-3.5" />
                        <span>{canAddRemarks ? 'Add Remark' : 'No updates yet'}</span>
                      </button>
                    )}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-500 whitespace-nowrap">
                    {formatRelativeDate(c.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {/* Officer Remarks / Work Progress Slide-Over Drawer */}
      {activeRemarkItem && (
        <div
          className="fixed inset-0 z-50 flex justify-end bg-slate-950/45"
          onClick={() => setActiveRemarkItem(null)}
        >
          <div
            className="w-full max-w-xl bg-slate-50 h-full overflow-y-auto shadow-2xl border-l border-slate-200 flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sticky top-0 z-10 bg-white border-b border-slate-200 px-5 py-4 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                  {activeRemarkItem.referenceNumber} ·{' '}
                  {activeRemarkItem.assignedDepartmentName ?? 'Manual review'}
                </p>
                <h3 className="font-display text-lg font-bold text-navy-900 truncate mt-0.5">
                  Officer Remarks & Work Progress
                </h3>
                <p className="text-xs text-slate-600 truncate mt-0.5">
                  {activeRemarkItem.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveRemarkItem(null)}
                className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-navy-900"
                aria-label="Close remarks panel"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 flex-1">
              <WorkProgressPanel
                complaintId={activeRemarkItem.id}
                referenceNumber={activeRemarkItem.referenceNumber}
                currentStatus={activeRemarkItem.status}
                canEdit={canAddRemarks}
                compact
                onSaved={load}
              />
            </div>

            <div className="sticky bottom-0 bg-white border-t border-slate-200 px-5 py-3 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => navigate(`/complaints/${activeRemarkItem.id}`)}
                className="text-xs font-semibold text-teal-700 hover:underline"
              >
                Open Full Grievance Dossier
              </button>
              <button
                type="button"
                onClick={() => setActiveRemarkItem(null)}
                className="px-4 py-1.5 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
