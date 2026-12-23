import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Calendar, Eye, EyeOff, Loader2, MessageSquarePlus, User } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { emitDataUpdated } from '../lib/events.ts';
import {
  DELAY_REASON_OPTIONS,
  formatShortDate,
  formatWorkUpdateCategory,
  getWorkUpdateCategoryClass,
  WORK_UPDATE_CATEGORIES,
} from '../lib/workUpdates.ts';
import { formatDateTime, formatStatus } from './StatusText.tsx';
import type { WorkUpdateCategory, WorkUpdateItem } from '../types.ts';

interface WorkProgressPanelProps {
  complaintId: number;
  referenceNumber: string;
  currentStatus: string;
  canEdit: boolean;
  onSaved?: () => void | Promise<void>;
  compact?: boolean;
}

export function WorkProgressPanel({
  complaintId,
  referenceNumber,
  currentStatus,
  canEdit,
  onSaved,
  compact = false,
}: WorkProgressPanelProps) {
  const [updates, setUpdates] = useState<WorkUpdateItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Form fields
  const [updateCategory, setUpdateCategory] = useState<WorkUpdateCategory>('progress_update');
  const [delayReasonOption, setDelayReasonOption] = useState<string>('Funds not yet approved');
  const [customDelayReason, setCustomDelayReason] = useState('');
  const [remarks, setRemarks] = useState('');
  const [assignedPersonnelName, setAssignedPersonnelName] = useState('');
  const [assignedPersonnelDesignation, setAssignedPersonnelDesignation] = useState('');
  const [assignedTeam, setAssignedTeam] = useState('');
  const [expectedCompletionDate, setExpectedCompletionDate] = useState('');
  const [visibleToCitizen, setVisibleToCitizen] = useState(true);

  const loadRemarks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<{ remarks: WorkUpdateItem[] }>(
        `/api/complaints/${complaintId}/remarks`,
      );
      setUpdates(res.remarks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load work progress updates.');
    } finally {
      setLoading(false);
    }
  }, [complaintId]);

  useEffect(() => {
    void loadRemarks();
  }, [loadRemarks]);

  const showDelayReason =
    updateCategory === 'delay_reason' || updateCategory === 'work_not_completed';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (remarks.trim().length < 5) {
      setError('Please enter clear remarks (minimum 5 characters).');
      return;
    }

    const finalDelayReason = showDelayReason
      ? delayReasonOption === 'Other'
        ? customDelayReason.trim() || 'Other'
        : delayReasonOption
      : null;

    setSaving(true);
    try {
      await apiRequest(`/api/complaints/${complaintId}/remarks`, {
        method: 'POST',
        body: JSON.stringify({
          updateCategory,
          delayReason: finalDelayReason,
          remarks: remarks.trim(),
          assignedPersonnelName: assignedPersonnelName.trim() || null,
          assignedPersonnelDesignation: assignedPersonnelDesignation.trim() || null,
          assignedTeam: assignedTeam.trim() || null,
          expectedCompletionDate: expectedCompletionDate || null,
          visibleToCitizen,
        }),
      });
      setRemarks('');
      setCustomDelayReason('');
      setExpectedCompletionDate('');
      setNotice(
        `Work progress update saved for ${referenceNumber}. Complaint status remains ${formatStatus(currentStatus)}.`,
      );
      await loadRemarks();
      emitDataUpdated();
      await onSaved?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save work update.');
    } finally {
      setSaving(false);
    }
  };

  const latest = updates[0] ?? null;

  return (
    <div className={compact ? 'space-y-5' : 'space-y-6'}>
      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-3.5 py-2.5 text-xs text-teal-900 font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3.5 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Latest update highlight */}
      {!loading && latest && (
        <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 space-y-2 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-medium text-slate-500 uppercase tracking-wide">
                Latest update
              </span>
              <span aria-hidden="true" className="text-slate-300">·</span>
              <span className={`font-semibold ${getWorkUpdateCategoryClass(latest.updateCategory)}`}>
                {formatWorkUpdateCategory(latest.updateCategory)}
              </span>
              {latest.delayReason && (
                <>
                  <span aria-hidden="true" className="text-slate-300">·</span>
                  <span className="text-slate-700 font-medium">{latest.delayReason}</span>
                </>
              )}
            </div>
            <span className="font-mono text-[11px] text-slate-500 tabular-nums">
              {formatDateTime(latest.createdAt)}
            </span>
          </div>
          <p className="text-slate-900 leading-relaxed whitespace-pre-wrap">{latest.remarks}</p>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-slate-600 pt-1">
            {(latest.assignedPersonnelName || latest.assignedTeam) && (
              <span className="inline-flex items-center gap-1">
                <User className="h-3 w-3 text-slate-400" />
                {[
                  latest.assignedPersonnelName,
                  latest.assignedPersonnelDesignation,
                  latest.assignedTeam,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </span>
            )}
            {latest.expectedCompletionDate && (
              <span className="inline-flex items-center gap-1 font-mono tabular-nums">
                <Calendar className="h-3 w-3 text-slate-400" />
                ETA {formatShortDate(latest.expectedCompletionDate)}
              </span>
            )}
            {canEdit && (
              <span className="inline-flex items-center gap-1 text-slate-500 ml-auto">
                {latest.visibleToCitizen ? (
                  <>
                    <Eye className="h-3 w-3 text-teal-600" /> Visible to citizen
                  </>
                ) : (
                  <>
                    <EyeOff className="h-3 w-3 text-slate-400" /> Internal only
                  </>
                )}
              </span>
            )}
          </div>
        </div>
      )}

      {/* Officer / Admin add update form */}
      {canEdit && (
        <form onSubmit={handleSubmit} className="rounded-lg border border-slate-200 bg-white p-4 space-y-3.5 text-xs">
          <div className="flex items-center justify-between gap-2">
            <h4 className="font-semibold text-navy-900 inline-flex items-center gap-1.5">
              <MessageSquarePlus className="h-3.5 w-3.5 text-teal-700" />
              Add work progress remark
            </h4>
            <span className="text-[11px] text-slate-500">
              Append-only history
            </span>
          </div>

          <div className={`grid grid-cols-1 ${compact ? 'gap-3' : 'sm:grid-cols-2 gap-3'}`}>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Work Status Category
              </label>
              <select
                value={updateCategory}
                onChange={(e) => setUpdateCategory(e.target.value as WorkUpdateCategory)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              >
                {WORK_UPDATE_CATEGORIES.map((cat) => (
                  <option key={cat.value} value={cat.value}>
                    {cat.label}
                  </option>
                ))}
              </select>
            </div>

            {showDelayReason ? (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Reason for Delay / Incomplete Work
                </label>
                <select
                  value={delayReasonOption}
                  onChange={(e) => setDelayReasonOption(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
                >
                  {DELAY_REASON_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div>
                <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                  Expected Completion Date (optional)
                </label>
                <input
                  type="date"
                  value={expectedCompletionDate}
                  onChange={(e) => setExpectedCompletionDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
                />
              </div>
            )}
          </div>

          {showDelayReason && delayReasonOption === 'Other' && (
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Specify delay reason
              </label>
              <input
                type="text"
                value={customDelayReason}
                onChange={(e) => setCustomDelayReason(e.target.value)}
                placeholder="Enter specific operational reason..."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
          )}

          <div>
            <label className="block text-[11px] font-semibold text-slate-700 mb-1">
              Remarks / Field Update (required)
            </label>
            <textarea
              rows={3}
              required
              minLength={5}
              value={remarks}
              onChange={(e) => setRemarks(e.target.value)}
              placeholder="Record field inspection findings, work completed, pending approvals, or reason work has not yet started..."
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
            />
          </div>

          <div className={`grid grid-cols-1 ${compact ? 'gap-2.5' : 'sm:grid-cols-3 gap-2.5'}`}>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Assigned Personnel Name
              </label>
              <input
                type="text"
                value={assignedPersonnelName}
                onChange={(e) => setAssignedPersonnelName(e.target.value)}
                placeholder="e.g., Srinivas Rao"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Designation
              </label>
              <input
                type="text"
                value={assignedPersonnelDesignation}
                onChange={(e) => setAssignedPersonnelDesignation(e.target.value)}
                placeholder="e.g., Field Supervisor"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
            <div>
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Team / Wing
              </label>
              <input
                type="text"
                value={assignedTeam}
                onChange={(e) => setAssignedTeam(e.target.value)}
                placeholder="e.g., Ward 14 Maintenance"
                className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
          </div>

          {showDelayReason && (
            <div className="max-w-xs">
              <label className="block text-[11px] font-semibold text-slate-700 mb-1">
                Expected Completion Date (optional)
              </label>
              <input
                type="date"
                value={expectedCompletionDate}
                onChange={(e) => setExpectedCompletionDate(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
              />
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-100">
            <label className="inline-flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={visibleToCitizen}
                onChange={(e) => setVisibleToCitizen(e.target.checked)}
                className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
              />
              <span>Visible to reporting citizen</span>
            </label>

            <button
              type="submit"
              disabled={saving || remarks.trim().length < 5}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-50"
            >
              {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              <span>{saving ? 'Saving...' : 'Save Update'}</span>
            </button>
          </div>

          <p className="text-[11px] text-slate-500">
            Saving remarks records progress only and does not automatically change complaint status ({formatStatus(currentStatus)}).
          </p>
        </form>
      )}

      {/* Full timestamped append-only history */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-slate-700">
            {canEdit ? 'Complete work progress history' : 'Department progress updates'}
          </h4>
          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
            {updates.length} update{updates.length === 1 ? '' : 's'}
          </span>
        </div>

        {loading ? (
          <p className="text-xs text-slate-500 py-3">Loading progress updates...</p>
        ) : updates.length === 0 ? (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 text-xs text-slate-500">
            {canEdit
              ? 'No work progress remarks recorded yet. Add the first inspection or execution update above.'
              : 'No department progress updates have been shared yet.'}
          </div>
        ) : (
          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
            {updates.map((u) => (
              <div key={u.id} className="p-3.5 space-y-1.5 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className={`font-semibold ${getWorkUpdateCategoryClass(u.updateCategory)}`}>
                      {formatWorkUpdateCategory(u.updateCategory)}
                    </span>
                    {u.delayReason && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-slate-700">{u.delayReason}</span>
                      </>
                    )}
                    {canEdit && !u.visibleToCitizen && (
                      <>
                        <span aria-hidden="true" className="text-slate-300">·</span>
                        <span className="text-[11px] text-slate-400 inline-flex items-center gap-0.5">
                          <EyeOff className="h-3 w-3" /> Internal
                        </span>
                      </>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {formatDateTime(u.createdAt)}
                  </span>
                </div>
                <p className="text-slate-800 leading-relaxed whitespace-pre-wrap">{u.remarks}</p>
                <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                  <span>
                    By {u.authorName}
                    {u.authorRole === 'admin' ? ' (Admin)' : ''}
                  </span>
                  {(u.assignedPersonnelName || u.assignedTeam) && (
                    <span>
                      · Assigned:{' '}
                      {[u.assignedPersonnelName, u.assignedPersonnelDesignation, u.assignedTeam]
                        .filter(Boolean)
                        .join(', ')}
                    </span>
                  )}
                  {u.expectedCompletionDate && (
                    <span className="font-mono tabular-nums">
                      · ETA: {formatShortDate(u.expectedCompletionDate)}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
