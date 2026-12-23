import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.tsx';
import { AppShell } from './components/AppShell.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { CitizenSubmitPage } from './pages/CitizenSubmitPage.tsx';
import { ComplaintsListPage } from './pages/ComplaintsListPage.tsx';
import { ComplaintDetailPage } from './pages/ComplaintDetailPage.tsx';
import { RoutingIntelligencePage } from './pages/RoutingIntelligencePage.tsx';
import { DuplicatesPage } from './pages/DuplicatesPage.tsx';
import { AdminDashboardPage } from './pages/AdminDashboardPage.tsx';
import { AdminManagePage } from './pages/AdminManagePage.tsx';
import { NotificationsPage } from './pages/NotificationsPage.tsx';

function AuthenticatedRoutes() {
  const { appUser, effectiveRole, loading } = useAuth();

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-sm text-slate-600">
        Loading CivicResolve...
      </div>
    );
  }

  if (!appUser) {
    return <LoginPage />;
  }

  const defaultHome = effectiveRole === 'admin' ? '/admin' : '/complaints';

  return (
    <AppShell>
      <Routes>
        <Route path="/" element={<Navigate to={defaultHome} replace />} />
        <Route path="/submit" element={<CitizenSubmitPage />} />
        <Route path="/complaints" element={<ComplaintsListPage />} />
        <Route path="/complaints/:id" element={<ComplaintDetailPage />} />
        <Route
          path="/routing"
          element={
            effectiveRole === 'officer' || effectiveRole === 'admin' ? (
              <RoutingIntelligencePage />
            ) : (
              <Navigate to="/complaints" replace />
            )
          }
        />
        <Route
          path="/duplicates"
          element={
            effectiveRole === 'officer' || effectiveRole === 'admin' ? (
              <DuplicatesPage />
            ) : (
              <Navigate to="/complaints" replace />
            )
          }
        />
        <Route
          path="/admin"
          element={effectiveRole === 'admin' ? <AdminDashboardPage /> : <Navigate to="/complaints" replace />}
        />
        <Route
          path="/admin/manage"
          element={effectiveRole === 'admin' ? <AdminManagePage /> : <Navigate to="/complaints" replace />}
        />
        <Route path="/notifications" element={<NotificationsPage />} />
        <Route path="*" element={<Navigate to={defaultHome} replace />} />
      </Routes>
    </AppShell>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <AuthenticatedRoutes />
      </AuthProvider>
    </BrowserRouter>
  );
}
