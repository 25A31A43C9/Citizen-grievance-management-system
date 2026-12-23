import { useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  CopyCheck,
  FilePlus2,
  GitBranch,
  Inbox,
  LogOut,
  Menu,
  Settings2,
  ShieldCheck,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import type { UserRole } from '../types.ts';

interface NavItem {
  to: string;
  label: string;
  icon: typeof Inbox;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/submit', label: 'File Grievance', icon: FilePlus2, roles: ['citizen', 'officer', 'admin'] },
  { to: '/complaints', label: 'Complaints Queue', icon: Inbox, roles: ['citizen', 'officer', 'admin'] },
  { to: '/routing', label: 'Self-Correcting AI', icon: GitBranch, roles: ['officer', 'admin'] },
  { to: '/duplicates', label: 'Duplicate Clusters', icon: CopyCheck, roles: ['officer', 'admin'] },
  { to: '/admin', label: 'Analytics Overview', icon: BarChart3, roles: ['admin'] },
  { to: '/admin/manage', label: 'Departments & Rules', icon: Settings2, roles: ['admin'] },
  { to: '/notifications', label: 'Notifications', icon: Bell, roles: ['citizen', 'officer', 'admin'] },
];

const ROUTE_TITLES: Record<string, string> = {
  '/submit': 'Submit New Grievance',
  '/complaints': 'Grievances Registry',
  '/routing': 'AI Self-Correcting Routing',
  '/duplicates': 'Duplicate Complaint Groups',
  '/admin': 'Administrative Analytics',
  '/admin/manage': 'Departments, Mappings & Governance',
  '/notifications': 'Notifications',
};

export function AppShell({ children }: { children: ReactNode }) {
  const { appUser, effectiveRole, setEffectiveRole, unreadNotifications, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const navigate = useNavigate();

  const visibleNav = NAV_ITEMS.filter((item) => item.roles.includes(effectiveRole));
  const title =
    ROUTE_TITLES[location.pathname] ??
    (location.pathname.startsWith('/complaints/') ? 'Complaint Dossier' : 'CivicResolve');

  const handleRoleSwitch = (nextRole: UserRole) => {
    setEffectiveRole(nextRole);
    if (nextRole === 'citizen') navigate('/complaints');
    else if (nextRole === 'officer') navigate('/complaints');
    else navigate('/admin');
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-navy-900 text-slate-100">
      <div className="flex items-center justify-between px-5 py-5 border-b border-white/10">
        <button
          type="button"
          onClick={() => navigate(effectiveRole === 'admin' ? '/admin' : '/complaints')}
          className="flex items-center gap-2.5 text-left"
        >
          <ShieldCheck className="h-5 w-5 text-teal-400 shrink-0" />
          <span className="font-display text-base font-bold tracking-tight text-white whitespace-nowrap">
            CivicResolve
          </span>
        </button>
        <button
          type="button"
          onClick={() => setSidebarOpen(false)}
          className="lg:hidden p-1 text-slate-300 hover:text-white"
          aria-label="Close sidebar"
        >
          <X className="h-5 w-5" />
        </button>
      </div>

      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          const isNotif = item.to === '/notifications';
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/admin'}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center justify-between px-3 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  isActive
                    ? 'bg-teal-700 text-white'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`
              }
            >
              <span className="flex items-center gap-2.5">
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </span>
              {isNotif && unreadNotifications > 0 && (
                <span className="font-mono text-xs tabular-nums text-teal-200">
                  {unreadNotifications}
                </span>
              )}
            </NavLink>
          );
        })}
      </nav>

      <div className="p-4 border-t border-white/10 space-y-3">
        <div className="text-xs">
          <p className="font-semibold text-white truncate">{appUser?.fullName}</p>
          <p className="text-slate-400 truncate mt-0.5">
            {appUser?.role === 'admin'
              ? 'Administrator'
              : appUser?.role === 'officer'
                ? 'Department Officer'
                : 'Citizen Account'}
          </p>
        </div>
        <button
          type="button"
          onClick={signOut}
          className="flex w-full items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium text-slate-300 hover:bg-white/10 hover:text-white transition-colors"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Sign Out</span>
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-slate-50">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block lg:w-64 lg:shrink-0 sticky top-0 h-screen">
        {sidebarContent}
      </aside>

      {/* Mobile drawer */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <div className="w-64 h-full shadow-xl">{sidebarContent}</div>
          <div className="flex-1 bg-slate-950/50" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main viewport */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between gap-4 bg-white border-b border-slate-200 px-4 sm:px-6 h-16">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <h1 className="font-display text-base sm:text-lg font-bold text-navy-900 truncate">
              {title}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {appUser?.role === 'admin' && (
              <div className="hidden sm:flex items-center gap-0.5 p-1 bg-slate-100 rounded-lg">
                {(['citizen', 'officer', 'admin'] as UserRole[]).map((role) => (
                  <button
                    key={role}
                    type="button"
                    onClick={() => handleRoleSwitch(role)}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 capitalize ${
                      effectiveRole === role
                        ? 'bg-white text-navy-900 shadow-xs'
                        : 'text-slate-600 hover:text-navy-900'
                    }`}
                  >
                    {role}
                  </button>
                ))}
              </div>
            )}

            <button
              type="button"
              onClick={() => navigate('/submit')}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-teal-700 text-white hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
            >
              New Grievance
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1360px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
