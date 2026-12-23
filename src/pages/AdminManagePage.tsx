import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Trash2, Plus, Save } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { useAuth } from '../context/AuthContext.tsx';
import { formatDateTime } from '../components/StatusText.tsx';

type Tab = 'departments' | 'mappings' | 'users' | 'escalations' | 'audit';

interface AdminUserRow {
  id: number;
  email: string;
  fullName: string;
  role: 'citizen' | 'officer' | 'admin';
  isDemo: boolean;
  officer: {
    id: number;
    departmentId: number;
    departmentName: string;
    employeeCode: string;
    designation: string;
  } | null;
}

interface AuditLogRow {
  id: number;
  actorName: string;
  actorRole: string;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  createdAt: string;
}

export function AdminManagePage() {
  const { departments, categories, mappings, escalationRules, refreshReference } = useAuth();
  const [tab, setTab] = useState<Tab>('departments');
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<AuditLogRow[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Add department form
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [deptScope, setDeptScope] = useState<'all' | 'rural_village' | 'urban_municipal' | 'highway_major'>('all');
  const [deptSla, setDeptSla] = useState(72);

  // Add mapping form
  const [mapCatId, setMapCatId] = useState('');
  const [mapDeptId, setMapDeptId] = useState('');
  const [mapJuris, setMapJuris] = useState<'all' | 'rural_village' | 'urban_municipal' | 'highway_major'>('rural_village');
  const [mapKeywords, setMapKeywords] = useState('');

  // Editable escalation rules
  const [ruleDrafts, setRuleDrafts] = useState<Record<number, { slaHours: number; escalateAfterHours: number; notifySenior: boolean; isActive: boolean }>>({});

  const loadAdminExtras = useCallback(async () => {
    try {
      const [uRes, lRes] = await Promise.all([
        apiRequest<{ users: AdminUserRow[] }>('/api/admin/users'),
        apiRequest<{ logs: AuditLogRow[] }>('/api/admin/audit-logs'),
      ]);
      setUsers(uRes.users);
      setLogs(lRes.logs);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load management data.');
    }
  }, []);

  useEffect(() => {
    void loadAdminExtras();
  }, [loadAdminExtras]);

  useEffect(() => {
    const init: typeof ruleDrafts = {};
    for (const r of escalationRules) {
      init[r.id] = {
        slaHours: r.slaHours,
        escalateAfterHours: r.escalateAfterHours,
        notifySenior: r.notifySenior,
        isActive: r.isActive,
      };
    }
    setRuleDrafts(init);
  }, [escalationRules]);

  const handleAddDept = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/departments', {
        method: 'POST',
        body: JSON.stringify({
          code: deptCode,
          name: deptName,
          jurisdictionScope: deptScope,
          defaultSlaHours: Number(deptSla),
        }),
      });
      setDeptCode('');
      setDeptName('');
      setNotice('Department added.');
      await refreshReference();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add department.');
    }
  };

  const handleAddMapping = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    try {
      await apiRequest('/api/admin/mappings', {
        method: 'POST',
        body: JSON.stringify({
          categoryId: Number(mapCatId),
          departmentId: Number(mapDeptId),
          jurisdictionType: mapJuris,
          keywordPattern: mapKeywords,
          priorityWeight: 20,
        }),
      });
      setMapKeywords('');
      setNotice('Jurisdiction mapping created.');
      await refreshReference();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add mapping.');
    }
  };

  const handleDeleteMapping = async (id: number) => {
    await apiRequest(`/api/admin/mappings/${id}`, { method: 'DELETE' });
    await refreshReference();
  };

  const handleSaveRule = async (id: number) => {
    const draft = ruleDrafts[id];
    if (!draft) return;
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/escalation-rules/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(draft),
      });
      setNotice('Escalation SLA rule updated.');
      await refreshReference();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save rule.');
    }
  };

  const handleRoleUpdate = async (userId: number, role: 'citizen' | 'officer' | 'admin', departmentId?: number) => {
    setError(null);
    setNotice(null);
    try {
      await apiRequest(`/api/admin/users/${userId}/role`, {
        method: 'PATCH',
        body: JSON.stringify({ role, ...(departmentId ? { departmentId } : {}) }),
      });
      setNotice('User role updated.');
      await loadAdminExtras();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update role.');
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="font-display text-2xl font-bold text-navy-900">Departments, mappings & governance</h2>
        <p className="text-sm text-slate-600 mt-0.5">
          Configure government departments, jurisdiction rules, officer assignments, SLA deadlines, and inspect audit logs.
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
        {(
          [
            { id: 'departments', label: 'Departments' },
            { id: 'mappings', label: 'Jurisdiction Mappings' },
            { id: 'users', label: 'Users & Officers' },
            { id: 'escalations', label: 'Escalation Rules' },
            { id: 'audit', label: 'Audit Logs' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-2 text-xs font-medium rounded-md whitespace-nowrap transition-colors ${
              tab === t.id ? 'bg-white text-navy-900 shadow-xs' : 'text-slate-600 hover:text-navy-900'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {notice && (
        <div className="rounded-lg border border-teal-200 bg-teal-50 px-4 py-2.5 text-xs text-teal-900 font-medium">
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-800">
          {error}
        </div>
      )}

      {tab === 'departments' && (
        <div className="space-y-6">
          <form onSubmit={handleAddDept} className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Code</label>
              <input required value={deptCode} onChange={(e) => setDeptCode(e.target.value)} placeholder="IRRIGATION" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div className="md:col-span-2">
              <label className="block text-xs font-medium text-slate-600 mb-1">Department Name</label>
              <input required value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder="Irrigation Department" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Scope</label>
              <select value={deptScope} onChange={(e) => setDeptScope(e.target.value as typeof deptScope)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white">
                <option value="all">All</option>
                <option value="rural_village">Rural Village</option>
                <option value="urban_municipal">Urban Municipal</option>
                <option value="highway_major">Major Highway</option>
              </select>
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800">
              <Plus className="h-3.5 w-3.5" /> Add
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4">Code</th>
                  <th className="py-3 px-4">Department</th>
                  <th className="py-3 px-4">Jurisdiction Scope</th>
                  <th className="py-3 px-4 text-right">Default SLA</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {departments.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-4 font-mono text-slate-700">{d.code}</td>
                    <td className="py-3 px-4 font-semibold text-navy-900">{d.name}</td>
                    <td className="py-3 px-4 text-slate-600 capitalize">{d.jurisdictionScope.replace(/_/g, ' ')}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{d.defaultSlaHours} h</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'mappings' && (
        <div className="space-y-6">
          <form onSubmit={handleAddMapping} className="rounded-xl border border-slate-200 bg-white p-5 grid grid-cols-1 md:grid-cols-5 gap-3 items-end">
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Category</label>
              <select required value={mapCatId} onChange={(e) => setMapCatId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white">
                <option value="">Select...</option>
                {categories.map((c) => (
                  <option key={c.id} value={String(c.id)}>{c.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Department</label>
              <select required value={mapDeptId} onChange={(e) => setMapDeptId(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white">
                <option value="">Select...</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>{d.name}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Jurisdiction</label>
              <select value={mapJuris} onChange={(e) => setMapJuris(e.target.value as typeof mapJuris)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs bg-white">
                <option value="rural_village">Rural Village</option>
                <option value="urban_municipal">Urban Municipal</option>
                <option value="highway_major">Major Highway</option>
                <option value="all">All</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-medium text-slate-600 mb-1">Keywords</label>
              <input value={mapKeywords} onChange={(e) => setMapKeywords(e.target.value)} placeholder="village road, panchayat" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-xs" />
            </div>
            <button type="submit" className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-lg bg-navy-900 text-white hover:bg-navy-800">
              <Plus className="h-3.5 w-3.5" /> Add Rule
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Jurisdiction</th>
                  <th className="py-3 px-4">Target Department</th>
                  <th className="py-3 px-4">Keywords</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {mappings.map((m) => (
                  <tr key={m.id}>
                    <td className="py-3 px-4 font-medium text-slate-900">
                      {categories.find((c) => c.id === m.categoryId)?.name ?? m.categoryId}
                    </td>
                    <td className="py-3 px-4 text-slate-600 capitalize">{m.jurisdictionType.replace(/_/g, ' ')}</td>
                    <td className="py-3 px-4 font-semibold text-teal-800">
                      {departments.find((d) => d.id === m.departmentId)?.name ?? m.departmentId}
                    </td>
                    <td className="py-3 px-4 text-slate-500">{m.keywordPattern || '—'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleDeleteMapping(m.id)}
                        className="text-slate-400 hover:text-red-700"
                        aria-label="Delete mapping"
                      >
                        <Trash2 className="h-4 w-4 inline" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === 'users' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-3 px-4">User</th>
                <th className="py-3 px-4">Email</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Department</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {users.map((u) => (
                <tr key={u.id}>
                  <td className="py-3 px-4 font-semibold text-slate-900">
                    {u.fullName} {u.isDemo && <span className="text-[10px] font-normal text-slate-400">(Demo)</span>}
                  </td>
                  <td className="py-3 px-4 text-slate-600">{u.email}</td>
                  <td className="py-3 px-4">
                    <select
                      value={u.role}
                      onChange={(e) =>
                        void handleRoleUpdate(
                          u.id,
                          e.target.value as 'citizen' | 'officer' | 'admin',
                          e.target.value === 'officer' ? (u.officer?.departmentId ?? departments[0]?.id) : undefined,
                        )
                      }
                      className="rounded border border-slate-300 px-2 py-1 text-xs bg-white capitalize"
                    >
                      <option value="citizen">citizen</option>
                      <option value="officer">officer</option>
                      <option value="admin">admin</option>
                    </select>
                  </td>
                  <td className="py-3 px-4 text-slate-700">{u.officer?.departmentName ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'escalations' && (
        <div className="rounded-xl border border-slate-200 bg-white divide-y divide-slate-200">
          {escalationRules.map((r) => {
            const draft = ruleDrafts[r.id] ?? r;
            return (
              <div key={r.id} className="p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="min-w-[120px]">
                  <p className="font-semibold text-navy-900 capitalize">{r.priority} priority</p>
                </div>
                <div className="flex flex-wrap items-center gap-4">
                  <label className="flex items-center gap-2">
                    <span className="text-slate-600">SLA hours:</span>
                    <input
                      type="number"
                      min={1}
                      max={720}
                      value={draft.slaHours}
                      onChange={(e) =>
                        setRuleDrafts((p) => ({
                          ...p,
                          [r.id]: { ...draft, slaHours: Number(e.target.value), escalateAfterHours: Number(e.target.value) },
                        }))
                      }
                      className="w-20 rounded border border-slate-300 px-2 py-1 font-mono tabular-nums"
                    />
                  </label>
                  <label className="flex items-center gap-1.5 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draft.notifySenior}
                      onChange={(e) =>
                        setRuleDrafts((p) => ({ ...p, [r.id]: { ...draft, notifySenior: e.target.checked } }))
                      }
                    />
                    <span>Notify senior officer</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => void handleSaveRule(r.id)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-teal-700 text-white font-semibold hover:bg-teal-800"
                  >
                    <Save className="h-3.5 w-3.5" /> Save
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {tab === 'audit' && (
        <div className="rounded-xl border border-slate-200 bg-white overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                <th className="py-3 px-4 whitespace-nowrap">Timestamp</th>
                <th className="py-3 px-4">Actor</th>
                <th className="py-3 px-4">Action</th>
                <th className="py-3 px-4">Entity</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {logs.map((l) => (
                <tr key={l.id}>
                  <td className="py-3 px-4 font-mono text-slate-500 whitespace-nowrap tabular-nums">
                    {formatDateTime(l.createdAt)}
                  </td>
                  <td className="py-3 px-4 text-slate-800">
                    {l.actorName} <span className="text-slate-400 capitalize">({l.actorRole})</span>
                  </td>
                  <td className="py-3 px-4 font-mono text-navy-900">{l.action}</td>
                  <td className="py-3 px-4 text-slate-600 font-mono">
                    {l.entityType} · {l.entityId}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
