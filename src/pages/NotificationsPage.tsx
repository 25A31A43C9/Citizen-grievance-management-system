import { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import type { NotificationItem } from '../types.ts';
import { formatDateTime } from '../components/StatusText.tsx';

export function NotificationsPage() {
  const { refreshSession } = useAuth();
  const navigate = useNavigate();
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ notifications: NotificationItem[] }>('/api/notifications');
      setItems(res.notifications);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markRead = async (n: NotificationItem) => {
    if (!n.isRead) {
      await apiRequest(`/api/notifications/${n.id}/read`, { method: 'POST' });
      await load();
      await refreshSession();
    }
    if (n.complaintId) {
      navigate(`/complaints/${n.complaintId}`);
    }
  };

  const markAllRead = async () => {
    await apiRequest('/api/notifications/read-all', { method: 'POST' });
    await load();
    await refreshSession();
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-bold text-navy-900">Notifications</h2>
          <p className="text-sm text-slate-600 mt-0.5">
            Persistent updates for submissions, routing corrections, escalations, and citizen verification requests.
          </p>
        </div>
        <button
          type="button"
          onClick={markAllRead}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
        >
          <CheckCheck className="h-3.5 w-3.5" />
          Mark all read
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
        {loading ? (
          <div className="p-8 text-center text-sm text-slate-500">Loading notifications...</div>
        ) : items.length === 0 ? (
          <div className="p-12 text-center space-y-2">
            <Bell className="h-6 w-6 text-slate-400 mx-auto" />
            <p className="text-sm font-semibold text-slate-900">No notifications yet</p>
            <p className="text-xs text-slate-500">Updates on your complaints will appear here automatically.</p>
          </div>
        ) : (
          items.map((n) => (
            <button
              key={n.id}
              type="button"
              onClick={() => void markRead(n)}
              className={`w-full text-left p-5 hover:bg-slate-50 transition-colors space-y-1 ${
                n.isRead ? 'opacity-75' : 'bg-teal-50/30'
              }`}
            >
              <div className="flex items-center justify-between gap-3">
                <p className={`text-sm ${n.isRead ? 'font-medium text-slate-800' : 'font-semibold text-navy-900'}`}>
                  {n.title}
                </p>
                <span className="font-mono text-[11px] text-slate-500 tabular-nums whitespace-nowrap">
                  {formatDateTime(n.createdAt)}
                </span>
              </div>
              <p className="text-xs text-slate-600 leading-relaxed">{n.message}</p>
            </button>
          ))
        )}
      </div>
    </div>
  );
}
