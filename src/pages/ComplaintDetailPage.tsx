import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  GitBranch,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import { apiRequest, fetchAuthorizedMediaBlobUrl } from '../lib/api.ts';
import { emitDataUpdated } from '../lib/events.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { LeafletMap } from '../components/LeafletMap.tsx';
import { WorkProgressPanel } from '../components/WorkProgressPanel.tsx';
import {
  formatDateTime,
  formatLanguage,
  formatStatus,
  PriorityText,
  RoutingBasisText,
  StatusText,
} from '../components/StatusText.tsx';
import type { ComplaintItem, RoutingFeedbackItem, WorkUpdateItem } from '../types.ts';

interface MediaItem {
  id: number;
  mediaType: string;
  fileName: string;
  mimeType: string;
  caption: string | null;
  url: string;
  aiConfidence: number | null;
  aiAnalysis: {
    visibleIssues?: string[];
    summary?: string;
    evidenceSufficient?: boolean;
    notes?: string;
    error?: string;
  } | null;
}

interface ComplaintDetailResponse {
  complaint: ComplaintItem;
  media: MediaItem[];
  voiceTranscriptions: Array<{
    id: number;
    detectedLanguage: string;
    originalTranscript: string;
    englishTranslation: string | null;
    modelUsed: string;
  }>;
  aiPredictions: Array<{
    id: number;
    modelName: string;
    detectedLanguage: string;
    predictedCategoryName: string | null;
    predictedDepartmentName: string | null;
    confidenceScore: number | null;
    keywords: string[];
    reasoningSummary: string;
    routingBasis: string;
    rawStatus: string;
    errorMessage: string | null;
    createdAt: string;
  }>;
  statusHistory: Array<{
    id: number;
    previousStatus: string | null;
    newStatus: string;
    previousDepartmentName: string | null;
    newDepartmentName: string | null;
    changedByName: string;
    note: string;
    createdAt: string;
  }>;
  routingFeedback: RoutingFeedbackItem[];
  appliedFeedback: {
    id: number;
    originalDepartmentName: string;
    correctedDepartmentName: string;
    correctionReason: string;
    complaintSnippet: string;
  } | null;
  workUpdates?: WorkUpdateItem[];
  resolutions: Array<{
    id: number;
    officerName: string;
    resolutionNotes: string;
    markedResolvedAt: string;
    verificationStatus: string;
    citizenVerifiedAt: string | null;
  }>;
  citizenFeedback: Array<{
    id: number;
    isResolved: boolean;
    reopenReason: string | null;
    comment: string | null;
    createdAt: string;
  }>;
  escalations: Array<{
    id: number;
    reason: string;
    escalationLevel: number;
    status: string;
    escalatedAt: string;
  }>;
  duplicateInfo: {
    group: { id: number; title: string; confirmationStatus: string; similarityScore: number };
    members: Array<{
      id: number;
      referenceNumber: string;
      title: string;
      similarityScore: number;
      distanceKm: number | null;
      isCanonical: boolean;
    }>;
  } | null;
}

function AuthorizedMedia({ item }: { item: MediaItem }) {
  const [blobUrl, setBlobUrl] = useState<string | null>(null);
  const [err, setErr] = useState(false);

  useEffect(() => {
    let active = true;
    let created: string | null = null;
    fetchAuthorizedMediaBlobUrl(item.url)
      .then((url) => {
        created = url;
        if (active) setBlobUrl(url);
      })
      .catch(() => {
        if (active) setErr(true);
      });
    return () => {
      active = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [item.url]);

  if (err) {
    return (
      <div className="rounded-lg border border-slate-200 bg-slate-100 p-4 text-xs text-slate-500">
        Media preview unavailable ({item.fileName})
      </div>
    );
  }
  if (!blobUrl) {
    return <div className="h-36 rounded-lg bg-slate-100 animate-pulse" />;
  }

  if (item.mimeType.startsWith('audio/')) {
    return (
      <div className="rounded-lg border border-slate-200 p-3 space-y-1.5">
        <p className="text-xs font-medium text-slate-700">{item.caption || 'Original voice recording'}</p>
        <audio controls src={blobUrl} className="w-full h-9" />
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-slate-200 overflow-hidden bg-white">
      <img src={blobUrl} alt={item.caption || item.fileName} className="w-full h-48 object-cover bg-slate-100" />
      <div className="p-3 space-y-1 text-xs">
        <p className="font-medium text-slate-900">
          {item.mediaType === 'resolution_evidence' ? 'Resolution evidence' : item.caption || item.fileName}
        </p>
        {item.aiAnalysis?.summary && (
          <p className="text-slate-600 leading-relaxed">
            {item.aiAnalysis.evidenceSufficient ? 'Visible evidence: ' : 'Limited visual evidence: '}
            {item.aiAnalysis.summary}
            {item.aiConfidence !== null ? ` (${Math.round(item.aiConfidence * 100)}%)` : ''}
          </p>
        )}
      </div>
    </div>
  );
}

export function ComplaintDetailPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { appUser, effectiveRole, departments, refreshSession } = useAuth();
  const [data, setData] = useState<ComplaintDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Officer action states
  const [correctModalOpen, setCorrectModalOpen] = useState(false);
  const [correctedDeptId, setCorrectedDeptId] = useState('');
  const [correctionReason, setCorrectionReason] = useState('');
  const [resolveNotes, setResolveNotes] = useState('');
  const [resolveFiles, setResolveFiles] = useState<File[]>([]);
  const [actionBusy, setActionBusy] = useState(false);

  // Citizen verification states
  const [reopenMode, setReopenMode] = useState(false);
  const [reopenReason, setReopenReason] = useState('');
  const [verifyComment, setVerifyComment] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<ComplaintDetailResponse>(`/api/complaints/${id}`);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load complaint dossier.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleAcceptRouting = async () => {
    if (!data) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/complaints/${data.complaint.id}/accept-routing`, { method: 'POST' });
      setNotice('AI routing accepted and verified for routing accuracy.');
      emitDataUpdated();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handlePriorityChange = async (nextPriority: 'critical' | 'high' | 'medium' | 'low') => {
    if (!data || nextPriority === data.complaint.priority) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/complaints/${data.complaint.id}/priority`, {
        method: 'PATCH',
        body: JSON.stringify({ priority: nextPriority }),
      });
      setNotice(`Priority updated to ${nextPriority}. SLA deadline recalculated live.`);
      emitDataUpdated();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Priority update failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCorrectRouting = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setActionBusy(true);
    setError(null);
    try {
      const res = await apiRequest<{ updatedDepartmentName: string }>(
        `/api/complaints/${data.complaint.id}/correct-routing`,
        {
          method: 'POST',
          body: JSON.stringify({
            correctedDepartmentId: Number(correctedDeptId),
            correctionReason: correctionReason.trim(),
          }),
        },
      );
      setNotice(
        `Re-routed to ${res.updatedDepartmentName}. Saved to pending AI routing feedback queue for admin approval.`,
      );
      setCorrectModalOpen(false);
      setCorrectionReason('');
      emitDataUpdated();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Routing correction failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolve = async (e: FormEvent) => {
    e.preventDefault();
    if (!data) return;
    setActionBusy(true);
    setError(null);
    try {
      const fd = new FormData();
      fd.append('resolutionNotes', resolveNotes.trim());
      for (const f of resolveFiles) fd.append('evidence', f);
      await apiRequest(`/api/complaints/${data.complaint.id}/resolve`, { method: 'POST', body: fd });
      setNotice('Marked resolved. Waiting for citizen confirmation before closing.');
      setResolveNotes('');
      setResolveFiles([]);
      emitDataUpdated();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Resolution submission failed.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleVerify = async (isResolved: boolean) => {
    if (!data) return;
    setActionBusy(true);
    setError(null);
    try {
      await apiRequest(`/api/complaints/${data.complaint.id}/verify`, {
        method: 'POST',
        body: JSON.stringify({
          isResolved,
          reopenReason: isResolved ? undefined : reopenReason.trim(),
          comment: verifyComment.trim() || undefined,
        }),
      });
      setNotice(
        isResolved
          ? 'Thank you for confirming. This complaint is now closed.'
          : 'Complaint reopened and escalated back to the assigned department.',
      );
      setReopenMode(false);
      setReopenReason('');
      setVerifyComment('');
      emitDataUpdated();
      await load();
      await refreshSession();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setActionBusy(false);
    }
  };

  if (loading) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading grievance dossier...</div>;
  }

  if (!data) {
    return (
      <div className="max-w-xl mx-auto p-10 text-center space-y-4">
        <p className="text-sm text-red-700">{error || 'Grievance not found.'}</p>
        <button
          type="button"
          onClick={() => navigate('/complaints')}
          className="px-4 py-2 text-xs font-semibold rounded-lg border border-slate-300 text-slate-700"
        >
          Back to Queue
        </button>
      </div>
    );
  }

  const c = data.complaint;
  const latestPred = data.aiPredictions[0];
  const isOfficerOrAdmin = effectiveRole === 'officer' || effectiveRole === 'admin';
  const isReportingCitizen = appUser?.id === c.citizenId || appUser?.role === 'admin';

  return (
    <div className="space-y-6">
      <button
        type="button"
        onClick={() => navigate('/complaints')}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-navy-900"
      >
        <ArrowLeft className="h-3.5 w-3.5" />
        Back to complaints queue
      </button>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-3 text-xs text-teal-900 font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {/* Header Dossier Card */}
      <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-3xl">
            <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
              <span className="font-mono font-medium text-slate-700 tabular-nums">{c.referenceNumber}</span>
              <span aria-hidden="true">·</span>
              <span>{c.categoryName ?? 'Pending triage'}</span>
              <span aria-hidden="true">·</span>
              <span>{formatLanguage(c.originalLanguage)}</span>
              <span aria-hidden="true">·</span>
              <span className="capitalize">{c.submissionChannel}</span>
              {c.isDemo && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="text-slate-400">Synthetic demo record</span>
                </>
              )}
            </div>
            <h2 className="font-display text-2xl font-bold text-navy-900">{c.title}</h2>
          </div>

          <div className="flex items-center gap-4">
            <PriorityText priority={c.priority} />
            <StatusText status={c.status} />
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-5 pt-5 border-t border-slate-200 text-xs">
          <div>
            <p className="text-slate-500 mb-1">Citizen Selected Dept</p>
            <p className="font-semibold text-slate-800">
              {c.citizenSelectedDepartmentName ?? 'Not specified'}
            </p>
            {c.departmentVerificationStatus === 'matched' && (
              <p className="text-[11px] text-emerald-700 mt-0.5">Matches AI</p>
            )}
            {c.departmentVerificationStatus === 'mismatch' && (
              <p className="text-[11px] text-amber-700 font-medium mt-0.5 inline-flex items-center gap-1">
                <AlertTriangle className="h-3 w-3" /> Mismatch flagged
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500 mb-1">AI Recommended Dept</p>
            <p className="font-semibold text-slate-800">{c.initialAiDepartmentName ?? 'Pending'}</p>
          </div>
          <div>
            <p className="text-slate-500 mb-1">Current Assigned Dept</p>
            <p className="font-semibold text-navy-900">{c.assignedDepartmentName ?? 'Manual review'}</p>
            <div className="mt-0.5">
              <RoutingBasisText basis={c.routingBasis} />
            </div>
          </div>
          <div>
            <p className="text-slate-500 mb-1">AI Confidence</p>
            <p className="font-mono text-sm font-semibold text-navy-900 tabular-nums">
              {c.confidenceScore !== null ? `${Math.round(c.confidenceScore * 100)}%` : 'Manual'}
            </p>
            {c.aiRoutingVerifiedStatus && c.aiRoutingVerifiedStatus !== 'unverified' && (
              <p className="text-[11px] text-slate-500 mt-0.5 capitalize">
                {c.aiRoutingVerifiedStatus.replace(/_/g, ' ')}
              </p>
            )}
          </div>
          <div>
            <p className="text-slate-500 mb-1">SLA Deadline</p>
            <p className={`font-mono text-sm font-semibold tabular-nums ${c.isOverdue ? 'text-red-700' : 'text-slate-900'}`}>
              {formatDateTime(c.slaDeadlineAt)}
              {c.isOverdue ? ' (Overdue)' : ''}
            </p>
          </div>
        </div>

        {c.departmentMismatchFlag && (
          <div className="rounded-lg border border-amber-300 bg-amber-50/80 p-4 flex items-start gap-2.5 text-xs text-amber-950">
            <AlertTriangle className="h-4 w-4 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold text-amber-900">
                Department Verification Mismatch: Citizen selected{' '}
                {c.citizenSelectedDepartmentName ?? 'another department'}, AI recommends{' '}
                {c.initialAiDepartmentName ?? 'manual triage'}.
              </p>
              {c.departmentVerificationNote && (
                <p className="text-amber-900 leading-relaxed">{c.departmentVerificationNote}</p>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Main 2-column content */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-6">
          {/* Original + Translation */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="text-sm font-semibold text-navy-900">Citizen submission (preserved verbatim)</h3>
            <p className="text-sm text-slate-900 leading-relaxed whitespace-pre-wrap">{c.originalText}</p>
            {c.translatedText && (
              <div className="pt-4 border-t border-slate-200">
                <p className="text-xs font-semibold text-slate-600 mb-1">Internal English translation</p>
                <p className="text-sm text-slate-700 leading-relaxed">{c.translatedText}</p>
              </div>
            )}
            {c.priorityReasons.length > 0 && (
              <div className="pt-4 border-t border-slate-200 text-xs text-slate-600">
                <span className="font-semibold text-slate-800">Priority factors: </span>
                {c.priorityReasons.join(' · ')}
              </div>
            )}
          </div>

          {/* Applied Self-Correction Alert */}
          {data.appliedFeedback && (
            <div className="rounded-xl border border-teal-200 bg-teal-50/70 p-5 space-y-1.5 text-xs">
              <div className="flex items-center gap-2 font-semibold text-teal-800">
                <GitBranch className="h-4 w-4" />
                <span>Self-Correcting Routing Applied (Verified Feedback #{data.appliedFeedback.id})</span>
              </div>
              <p className="text-teal-900 leading-relaxed">
                Past officer correction changed routing from{' '}
                <strong>{data.appliedFeedback.originalDepartmentName}</strong> to{' '}
                <strong>{data.appliedFeedback.correctedDepartmentName}</strong>. Reason:{' '}
                {data.appliedFeedback.correctionReason}
              </p>
            </div>
          )}

          {/* Officer Remarks & Work Progress Panel (separate from status transitions!) */}
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="space-y-0.5">
              <h3 className="text-sm font-semibold text-navy-900">
                {isOfficerOrAdmin ? 'Officer remarks & work progress' : 'Department progress updates'}
              </h3>
              <p className="text-xs text-slate-500">
                {isOfficerOrAdmin
                  ? 'Record timestamped work updates, delay reasons, assigned field staff, and expected completion dates. Previous updates are preserved.'
                  : 'Read-only progress updates shared by the assigned government department.'}
              </p>
            </div>
            <WorkProgressPanel
              complaintId={c.id}
              referenceNumber={c.referenceNumber}
              currentStatus={c.status}
              canEdit={isOfficerOrAdmin}
              onSaved={load}
            />
          </div>

          {/* Citizen Resolution Verification Panel */}
          {c.status === 'resolved_pending_verification' && isReportingCitizen && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-emerald-900">Verify resolution</h3>
                <p className="text-xs text-emerald-800">
                  The department officer marked this issue as resolved. Please confirm whether the problem has actually been fixed.
                </p>
              </div>
              {data.resolutions[0] && (
                <p className="text-xs text-slate-800 bg-white border border-emerald-200 rounded-lg p-3">
                  <strong>Officer note:</strong> {data.resolutions[0].resolutionNotes}
                </p>
              )}

              {!reopenMode ? (
                <div className="flex flex-wrap items-center gap-3">
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void handleVerify(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Yes, Issue Resolved (Close)
                  </button>
                  <button
                    type="button"
                    onClick={() => setReopenMode(true)}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg border border-amber-400 bg-white text-amber-800 hover:bg-amber-50"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    No, Reopen Complaint
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  <textarea
                    rows={3}
                    value={reopenReason}
                    onChange={(e) => setReopenReason(e.target.value)}
                    placeholder="Explain what remains unresolved..."
                    className="w-full rounded-lg border border-amber-300 bg-white px-3 py-2 text-xs"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={actionBusy || reopenReason.trim().length < 5}
                      onClick={() => void handleVerify(false)}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-amber-700 text-white hover:bg-amber-800 disabled:opacity-50"
                    >
                      Confirm Reopen
                    </button>
                    <button
                      type="button"
                      onClick={() => setReopenMode(false)}
                      className="px-3 py-2 text-xs font-medium text-slate-600"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Media gallery */}
          {data.media.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
              <h3 className="text-sm font-semibold text-navy-900">Attached media & AI inspection</h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {data.media.map((m) => (
                  <AuthorizedMedia key={m.id} item={m} />
                ))}
              </div>
            </div>
          )}

          {/* Duplicate group info */}
          {data.duplicateInfo && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-navy-900">Linked duplicate complaint group</h3>
                <span className="text-xs font-medium text-slate-600 capitalize">
                  {data.duplicateInfo.group.confirmationStatus} ·{' '}
                  {Math.round(data.duplicateInfo.group.similarityScore * 100)}% similarity
                </span>
              </div>
              <div className="divide-y divide-slate-200 text-xs">
                {data.duplicateInfo.members.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => navigate(`/complaints/${m.id}`)}
                    className="w-full py-2.5 flex items-center justify-between text-left hover:text-teal-700"
                  >
                    <span className="truncate">
                      <span className="font-mono text-slate-600 mr-2">{m.referenceNumber}</span>
                      {m.title}
                    </span>
                    <span className="font-mono text-slate-500 whitespace-nowrap ml-2">
                      {m.isCanonical ? 'Original' : `${Math.round(m.similarityScore * 100)}%`}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* AI Reasoning History */}
          {latestPred && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3 text-xs">
              <h3 className="text-sm font-semibold text-navy-900">AI processing analysis</h3>
              <p className="text-slate-700 leading-relaxed">{latestPred.reasoningSummary}</p>
              {latestPred.keywords.length > 0 && (
                <p className="text-slate-500">
                  Extracted keywords: {latestPred.keywords.join(', ')}
                </p>
              )}
              {latestPred.errorMessage && (
                <p className="text-red-700 font-medium">Error logged: {latestPred.errorMessage}</p>
              )}
            </div>
          )}

          {/* Location Map */}
          {c.latitude !== null && c.longitude !== null && (
            <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-navy-900">Geographic pin</h3>
                <span className="text-xs text-slate-500">
                  {c.wardOrVillage ?? c.addressLabel ?? `${c.latitude}, ${c.longitude}`}
                </span>
              </div>
              <LeafletMap
                center={[c.latitude, c.longitude]}
                zoom={14}
                heightClass="h-56"
                markers={[
                  {
                    id: c.id,
                    lat: c.latitude,
                    lng: c.longitude,
                    label: c.referenceNumber,
                    sublabel: c.wardOrVillage ?? c.title,
                    priority: c.priority,
                    isDemo: c.isDemo,
                  },
                ]}
              />
            </div>
          )}
        </div>

        {/* Right rail: Officer Actions + Routing Corrections + Timeline */}
        <div className="lg:col-span-4 space-y-6">
          {isOfficerOrAdmin && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
              <h3 className="text-sm font-semibold text-navy-900">Officer actions</h3>
              <div className="grid grid-cols-1 gap-2">
                {c.status !== 'closed' && (
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={handleAcceptRouting}
                    className="w-full py-2 px-3 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-50"
                  >
                    Accept Routing & Start Work
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setCorrectModalOpen(true)}
                  className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-3 text-xs font-semibold rounded-lg border border-teal-700 text-teal-800 hover:bg-teal-50"
                >
                  <GitBranch className="h-3.5 w-3.5" />
                  Correct Wrong Department
                </button>
              </div>

              <div className="pt-3 border-t border-slate-200">
                <label htmlFor="detail-priority" className="block text-[11px] font-semibold text-slate-600 mb-1">
                  Adjust Priority & SLA
                </label>
                <select
                  id="detail-priority"
                  disabled={actionBusy}
                  value={c.priority}
                  onChange={(e) =>
                    void handlePriorityChange(
                      e.target.value as 'critical' | 'high' | 'medium' | 'low',
                    )
                  }
                  className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs text-slate-900 focus:outline-none focus:border-teal-600"
                >
                  <option value="critical">Critical (12h SLA)</option>
                  <option value="high">High (24h SLA)</option>
                  <option value="medium">Medium (72h SLA)</option>
                  <option value="low">Low (120h SLA)</option>
                </select>
              </div>

              {c.status !== 'closed' && (
                <form onSubmit={handleResolve} className="pt-4 border-t border-slate-200 space-y-3">
                  <label className="block text-xs font-semibold text-slate-700">
                    Submit resolution (requires citizen verification)
                  </label>
                  <textarea
                    rows={3}
                    required
                    value={resolveNotes}
                    onChange={(e) => setResolveNotes(e.target.value)}
                    placeholder="Describe field work completed..."
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs focus:outline-none focus:border-teal-600"
                  />
                  <label className="flex items-center gap-2 text-xs text-slate-600 cursor-pointer">
                    <Upload className="h-3.5 w-3.5 text-slate-500" />
                    <span>
                      {resolveFiles.length > 0
                        ? `${resolveFiles.length} evidence photo(s) attached`
                        : 'Attach resolution photo(s)'}
                    </span>
                    <input
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      multiple
                      onChange={(e) => setResolveFiles(Array.from(e.target.files ?? []).slice(0, 3))}
                      className="hidden"
                    />
                  </label>
                  <button
                    type="submit"
                    disabled={actionBusy || resolveNotes.trim().length < 8}
                    className="w-full py-2 px-3 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
                  >
                    {actionBusy ? 'Saving...' : 'Mark Resolved (Request Check)'}
                  </button>
                </form>
              )}
            </div>
          )}

          {/* Routing correction history */}
          {data.routingFeedback.length > 0 && (
            <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-3">
              <h3 className="text-sm font-semibold text-navy-900">Routing correction history</h3>
              <div className="divide-y divide-slate-200 text-xs">
                {data.routingFeedback.map((fb) => (
                  <div key={fb.id} className="py-3 first:pt-0 last:pb-0 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-slate-900">
                        {fb.originalDepartmentName} → {fb.correctedDepartmentName}
                      </span>
                      <span
                        className={`font-medium capitalize ${
                          fb.approvalStatus === 'approved'
                            ? 'text-teal-700'
                            : fb.approvalStatus === 'rejected'
                              ? 'text-red-700'
                              : 'text-amber-700'
                        }`}
                      >
                        {fb.approvalStatus}
                      </span>
                    </div>
                    <p className="text-slate-600 leading-relaxed">{fb.correctionReason}</p>
                    <p className="text-[11px] text-slate-400">
                      By {fb.officerName} · {formatDateTime(fb.createdAt)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Escalations */}
          {data.escalations.length > 0 && (
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-5 space-y-2 text-xs">
              <div className="flex items-center gap-1.5 font-semibold text-red-800">
                <ShieldAlert className="h-4 w-4" />
                <span>Escalation history</span>
              </div>
              {data.escalations.map((esc) => (
                <div key={esc.id} className="space-y-0.5 text-red-900">
                  <p>{esc.reason}</p>
                  <p className="text-[11px] text-red-700">
                    Level {esc.escalationLevel} · {esc.status} · {formatDateTime(esc.escalatedAt)}
                  </p>
                </div>
              ))}
            </div>
          )}

          {/* Status timeline */}
          <div className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
            <h3 className="text-sm font-semibold text-navy-900">Audit & status timeline</h3>
            <div className="space-y-4">
              {data.statusHistory.map((h) => (
                <div key={h.id} className="space-y-0.5 pb-3 border-b border-slate-100 last:border-0 last:pb-0 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900">{formatStatus(h.newStatus)}</span>
                    <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                      {formatDateTime(h.createdAt)}
                    </span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">{h.note}</p>
                  <p className="text-[11px] text-slate-400">{h.changedByName}</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* Correct Routing Modal */}
      {correctModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4">
          <form
            onSubmit={handleCorrectRouting}
            className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4"
          >
            <div className="space-y-1">
              <h3 className="font-display text-lg font-bold text-navy-900">
                Correct AI Department Routing
              </h3>
              <p className="text-xs text-slate-600">
                Current assignment: <strong>{c.assignedDepartmentName ?? 'None'}</strong>. This correction will be stored for administrator verification before improving future AI recommendations.
              </p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Correct Department
              </label>
              <select
                required
                value={correctedDeptId}
                onChange={(e) => setCorrectedDeptId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
              >
                <option value="">Select correct department...</option>
                {departments
                  .filter((d) => d.id !== c.assignedDepartmentId)
                  .map((d) => (
                    <option key={d.id} value={String(d.id)}>
                      {d.name}
                    </option>
                  ))}
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">
                Mandatory Correction Reason
              </label>
              <textarea
                rows={3}
                required
                minLength={8}
                value={correctionReason}
                onChange={(e) => setCorrectionReason(e.target.value)}
                placeholder="e.g., This internal village road falls under Panchayat Raj Department jurisdiction, not Roads & Buildings."
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setCorrectModalOpen(false)}
                className="px-4 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50"
              >
                {actionBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save Correction Feedback
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
