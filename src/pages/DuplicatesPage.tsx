import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Check, CopyCheck, X } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatLanguage, StatusText } from '../components/StatusText.tsx';

interface DuplicateGroupItem {
  id: number;
  title: string;
  summary: string;
  categoryName: string;
  similarityScore: number;
  confirmationStatus: 'pending' | 'confirmed' | 'rejected';
  members: Array<{
    id: number;
    complaintId: number;
    referenceNumber: string;
    title: string;
    originalLanguage: string;
    originalText: string;
    translatedText: string | null;
    status: string;
    wardOrVillage: string | null;
    similarityScore: number;
    distanceKm: number | null;
    isCanonical: boolean;
    isDemo: boolean;
  }>;
}

export function DuplicatesPage() {
  const { appUser } = useAuth();
  const navigate = useNavigate();
  const [groups, setGroups] = useState<DuplicateGroupItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ groups: DuplicateGroupItem[] }>('/api/duplicates');
      setGroups(res.groups);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load duplicate groups.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleReview = async (id: number, decision: 'confirmed' | 'rejected') => {
    await apiRequest(`/api/duplicates/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    await load();
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-navy-900">Duplicate complaint groups</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Detected via semantic embeddings, category alignment, and geographic proximity. Individual citizen submissions are always preserved.
        </p>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800">
          {error}
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-sm text-slate-500">Loading duplicate clusters...</div>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-12 text-center space-y-2">
          <CopyCheck className="h-6 w-6 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-900">No duplicate groups detected</p>
          <p className="text-xs text-slate-500">Similar complaints submitted near the same area will cluster here automatically.</p>
        </div>
      ) : (
        <div className="space-y-5">
          {groups.map((g) => (
            <div key={g.id} className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-6 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <span>{g.categoryName}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{Math.round(g.similarityScore * 100)}% similarity</span>
                    <span aria-hidden="true">·</span>
                    <span className="capitalize font-medium text-slate-700">{g.confirmationStatus}</span>
                  </div>
                  <h3 className="text-base font-semibold text-navy-900">{g.title}</h3>
                  <p className="text-xs text-slate-600">{g.summary}</p>
                </div>

                {appUser?.role === 'admin' && g.confirmationStatus === 'pending' && (
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleReview(g.id, 'confirmed')}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 whitespace-nowrap"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Confirm Group
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleReview(g.id, 'rejected')}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap"
                    >
                      <X className="h-3.5 w-3.5" />
                      Reject
                    </button>
                  </div>
                )}
              </div>

              <div className="divide-y divide-slate-200">
                {g.members.map((m) => (
                  <div
                    key={m.id}
                    onClick={() => navigate(`/complaints/${m.complaintId}`)}
                    className="p-5 hover:bg-slate-50 cursor-pointer flex flex-col sm:flex-row sm:items-start justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono font-semibold text-navy-900 tabular-nums">
                          {m.referenceNumber}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="font-medium text-slate-700">
                          {m.isCanonical ? 'Original report' : 'Related submission'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{formatLanguage(m.originalLanguage)}</span>
                        {m.distanceKm !== null && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono tabular-nums">
                              {m.distanceKm === 0 ? 'Origin' : `${Math.round(m.distanceKm * 1000)} m away`}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="text-slate-900 font-medium">{m.originalText}</p>
                      {m.translatedText && (
                        <p className="text-slate-500">Translation: {m.translatedText}</p>
                      )}
                    </div>
                    <StatusText status={m.status} />
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
