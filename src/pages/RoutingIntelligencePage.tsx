import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Check, GitBranch, Loader2, Play, X, AlertTriangle } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { emitDataUpdated, subscribeDataUpdated } from '../lib/events.ts';
import { sortDepartmentsByCivicOrder } from '../lib/workUpdates.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { RoutingFeedbackItem } from '../types.ts';
import { formatDateTime, RoutingBasisText } from '../components/StatusText.tsx';

interface RoutingAnalytics {
  totalRecommendations: number;
  correctedCases: number;
  confirmedCorrectCount: number;
  correctedVerifiedCount: number;
  verifiedRoutingTotal: number;
  unverifiedRoutingCount: number;
  approvedCount: number;
  pendingCount: number;
  rejectedCount: number;
  incorrectRoutingPercentage: number;
  routingAccuracyPercentage: number | null;
  routingAccuracyState: 'verified' | 'insufficient_data';
  selfCorrectedAppliedCount: number;
  totalTimesRuleApplied: number;
  departmentStats: Array<{ department: string; misroutedFrom: number; correctedTo: number }>;
  misroutedCategories: Array<{ category: string; count: number }>;
  lastUpdatedAt?: string;
}

interface SimulationResult {
  categoryName: string | null;
  initialDepartmentName: string | null;
  recommendedDepartmentName: string | null;
  citizenSelectedDepartmentName?: string | null;
  departmentMismatchFlag?: boolean;
  departmentVerificationStatus?: 'matched' | 'mismatch' | 'ai_unavailable' | 'not_specified';
  departmentVerificationNote?: string | null;
  confidenceScore: number | null;
  routingBasis: string;
  reasoningSummary: string;
  approvedFeedbackCountEvaluated: number;
  matchedFeedbackDetails: Array<{
    id: number;
    similarity: number;
    fromDept: string;
    toDept: string;
    reason: string;
  }>;
  error?: string;
}

export function RoutingIntelligencePage() {
  const { appUser, departments } = useAuth();
  const orderedDepartments = sortDepartmentsByCivicOrder(departments);
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState<RoutingAnalytics | null>(null);
  const [feedback, setFeedback] = useState<RoutingFeedbackItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [reviewingId, setReviewingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Live Self-Correcting Routing Simulator
  const [simText, setSimText] = useState('Our village road near the temple is damaged with deep potholes.');
  const [simLocality, setSimLocality] = useState<'rural_village' | 'urban_municipal' | 'highway_major' | 'unknown'>('rural_village');
  const [simCitizenDeptId, setSimCitizenDeptId] = useState('');
  const [simLoading, setSimLoading] = useState(false);
  const [simResult, setSimResult] = useState<SimulationResult | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [aRes, fRes] = await Promise.all([
        apiRequest<RoutingAnalytics>('/api/routing/analytics'),
        apiRequest<{ feedback: RoutingFeedbackItem[] }>('/api/routing/feedback'),
      ]);
      setAnalytics(aRes);
      setFeedback(fRes.feedback);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load routing intelligence.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    return subscribeDataUpdated(() => {
      void load();
    });
  }, [load]);

  const handleReview = async (id: number, decision: 'approved' | 'rejected') => {
    setReviewingId(id);
    setNotice(null);
    setError(null);
    try {
      await apiRequest(`/api/routing/feedback/${id}/review`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          adminNote:
            decision === 'approved'
              ? 'Approved as verified training feedback for AI self-correcting routing.'
              : 'Rejected; excluded from future routing guidance.',
        }),
      });
      setNotice(
        decision === 'approved'
          ? 'Feedback approved and indexed for future self-correcting routing.'
          : 'Feedback rejected and excluded from routing learning.',
      );
      emitDataUpdated();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update feedback status.');
    } finally {
      setReviewingId(null);
    }
  };

  const handleSimulate = async (e: FormEvent) => {
    e.preventDefault();
    setSimLoading(true);
    setError(null);
    try {
      const res = await apiRequest<SimulationResult>('/api/routing/simulate', {
        method: 'POST',
        body: JSON.stringify({
          text: simText,
          localityType: simLocality,
          citizenSelectedDepartmentId: simCitizenDeptId ? Number(simCitizenDeptId) : null,
        }),
      });
      setSimResult(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Simulation failed.');
    } finally {
      setSimLoading(false);
    }
  };

  if (loading && !analytics) {
    return <div className="p-10 text-center text-sm text-slate-500">Loading self-correcting routing data...</div>;
  }

  return (
    <div className="space-y-6">
      <div className="space-y-1">
        <h2 className="font-display text-2xl font-bold text-navy-900">
          AI self-correcting complaint routing
        </h2>
        <p className="text-sm text-slate-600">
          Verified officer corrections are reviewed by administrators, indexed semantically, and automatically applied to future similar grievances while preserving full routing history.
        </p>
      </div>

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

      {/* KPI Strip */}
      {analytics && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs text-slate-500">Total Recommendations</p>
            <p className="font-mono text-2xl font-semibold text-navy-900 tabular-nums mt-1">
              {analytics.totalRecommendations}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs text-slate-500">Corrected Cases</p>
            <p className="font-mono text-2xl font-semibold text-amber-700 tabular-nums mt-1">
              {analytics.correctedCases}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs text-slate-500">Verified Accuracy</p>
            <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
              {analytics.routingAccuracyPercentage !== null
                ? `${analytics.routingAccuracyPercentage}%`
                : '—'}
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              {analytics.confirmedCorrectCount}/{analytics.verifiedRoutingTotal} verified
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs text-slate-500">Approved Rules</p>
            <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
              {analytics.approvedCount}
            </p>
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <p className="text-xs text-slate-500">Times Rule Applied</p>
            <p className="font-mono text-2xl font-semibold text-teal-700 tabular-nums mt-1">
              {analytics.totalTimesRuleApplied}
            </p>
          </div>
        </div>
      )}

      {/* Live Self-Correcting Routing Test Harness */}
      <form
        onSubmit={handleSimulate}
        className="rounded-xl border border-slate-200 bg-white p-6 space-y-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-navy-900 flex items-center gap-2">
              <GitBranch className="h-4 w-4 text-teal-700" />
              Test live routing against approved feedback
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Runs the real PostgreSQL approved-feedback lookup and Gemini classifier without creating a complaint record.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {analytics?.approvedCount ?? 0} approved rule(s) active
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
          <input
            type="text"
            required
            minLength={5}
            value={simText}
            onChange={(e) => setSimText(e.target.value)}
            placeholder="Type any complaint text (English, Telugu, Hindi)..."
            className="md:col-span-2 rounded-lg border border-slate-300 px-3.5 py-2 text-sm text-slate-900 focus:outline-none focus:border-teal-600"
          />
          <select
            value={simLocality}
            onChange={(e) =>
              setSimLocality(
                e.target.value as 'rural_village' | 'urban_municipal' | 'highway_major' | 'unknown',
              )
            }
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="rural_village">Rural / Village</option>
            <option value="urban_municipal">Urban / Municipal</option>
            <option value="highway_major">Major Road / Highway</option>
            <option value="unknown">Unspecified</option>
          </select>
          <select
            value={simCitizenDeptId}
            onChange={(e) => setSimCitizenDeptId(e.target.value)}
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm bg-white"
          >
            <option value="">Citizen dept (optional)</option>
            {orderedDepartments.map((d) => (
              <option key={d.id} value={String(d.id)}>
                {d.name}
              </option>
            ))}
          </select>
          <button
            type="submit"
            disabled={simLoading}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800 disabled:opacity-60 whitespace-nowrap"
          >
            {simLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />}
            Run Routing Test
          </button>
        </div>

        {simResult && (
          <div className="rounded-lg border border-slate-200 bg-slate-50 p-4 space-y-3 text-xs">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <p className="text-slate-500">Baseline Recommendation</p>
                <p className="font-semibold text-slate-800 mt-0.5">
                  {simResult.initialDepartmentName ?? 'Manual review'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Final Self-Corrected Output</p>
                <p className="font-semibold text-teal-800 mt-0.5">
                  {simResult.recommendedDepartmentName ?? 'Manual review'}
                </p>
                <div className="mt-0.5">
                  <RoutingBasisText basis={simResult.routingBasis} />
                </div>
              </div>
              <div>
                <p className="text-slate-500">Category & Confidence</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {simResult.categoryName ?? 'Unclassified'} ·{' '}
                  <span className="font-mono">
                    {simResult.confidenceScore !== null ? `${Math.round(simResult.confidenceScore * 100)}%` : '—'}
                  </span>
                </p>
              </div>
            </div>
            <p className="text-slate-700 leading-relaxed">{simResult.reasoningSummary}</p>
            {simResult.departmentVerificationStatus === 'mismatch' && (
              <p className="text-amber-800 font-medium inline-flex items-center gap-1.5">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>
                  Mismatch detected: Citizen selected {simResult.citizenSelectedDepartmentName}, AI recommends {simResult.recommendedDepartmentName}.{' '}
                  {simResult.departmentVerificationNote ?? ''}
                </span>
              </p>
            )}
            {simResult.departmentVerificationStatus === 'matched' && (
              <p className="text-emerald-700 font-medium">
                Department verified: Citizen choice ({simResult.citizenSelectedDepartmentName}) matches AI recommendation.
              </p>
            )}
            {simResult.matchedFeedbackDetails.map((m) => (
              <p key={m.id} className="text-teal-800 font-medium">
                Applied Feedback #{m.id} ({Math.round(m.similarity * 100)}% match): {m.fromDept} → {m.toDept}
              </p>
            ))}
            {simResult.error && <p className="text-red-700 font-medium">{simResult.error}</p>}
          </div>
        )}
      </form>

      {/* Officer Correction Approval Queue */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-navy-900">Officer routing corrections queue</h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Unverified corrections are never used for AI routing until explicitly approved by an administrator.
            </p>
          </div>
          <span className="font-mono text-xs text-amber-700 tabular-nums">
            {analytics?.pendingCount ?? 0} pending review
          </span>
        </div>

        <div className="divide-y divide-slate-200">
          {feedback.length === 0 ? (
            <div className="p-8 text-center text-xs text-slate-500">
              No officer routing corrections recorded yet.
            </div>
          ) : (
            feedback.map((fb) => (
              <div key={fb.id} className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs">
                <div className="space-y-1.5 flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/complaints/${fb.complaintId}`)}
                      className="font-mono font-semibold text-teal-700 hover:underline tabular-nums"
                    >
                      {fb.complaintRef}
                    </button>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-navy-900">
                      {fb.originalDepartmentName} → {fb.correctedDepartmentName}
                    </span>
                    <span aria-hidden="true">·</span>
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
                  <p className="text-slate-700 leading-relaxed">{fb.correctionReason}</p>
                  <p className="text-[11px] text-slate-500">
                    {fb.categoryName} · {fb.localityType.replace(/_/g, ' ')} · Submitted by {fb.officerName} ·{' '}
                    {formatDateTime(fb.createdAt)} · Applied {fb.timesApplied} time(s)
                  </p>
                </div>

                {appUser?.role === 'admin' && fb.approvalStatus === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={reviewingId === fb.id}
                      onClick={() => void handleReview(fb.id, 'approved')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 disabled:opacity-50 whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Approve for AI Learning
                    </button>
                    <button
                      type="button"
                      disabled={reviewingId === fb.id}
                      onClick={() => void handleReview(fb.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-50 whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* Charts */}
      {analytics && (analytics.departmentStats.length > 0 || analytics.misroutedCategories.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="text-sm font-semibold text-navy-900">Department-wise correction activity</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.departmentStats} margin={{ left: -12, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="department" tick={{ fontSize: 11 }} interval={0} angle={-12} textAnchor="end" height={54} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="misroutedFrom" name="Misrouted From" fill="#d97706" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="correctedTo" name="Corrected To" fill="#0f766e" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <h3 className="text-sm font-semibold text-navy-900">Most frequently misrouted categories</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.misroutedCategories} margin={{ left: -12, right: 8 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="category" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                  <Tooltip />
                  <Bar dataKey="count" name="Corrections" fill="#0b1f3a" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
