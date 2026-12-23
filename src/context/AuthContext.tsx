import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { onAuthStateChanged, type User as FirebaseUser } from 'firebase/auth';
import { auth, logOut, signInWithGoogle } from '../lib/firebase.ts';
import { apiRequest, setApiActiveRole } from '../lib/api.ts';
import type { AppUser, Category, Department, DepartmentMapping, EscalationRule, UserRole } from '../types.ts';

interface AuthContextValue {
  firebaseUser: FirebaseUser | null;
  appUser: AppUser | null;
  effectiveRole: UserRole;
  setEffectiveRole: (role: UserRole) => void;
  unreadNotifications: number;
  departments: Department[];
  categories: Category[];
  mappings: DepartmentMapping[];
  escalationRules: EscalationRule[];
  loading: boolean;
  authError: string | null;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
  refreshReference: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [appUser, setAppUser] = useState<AppUser | null>(null);
  const [effectiveRole, setEffectiveRoleState] = useState<UserRole>('citizen');
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [mappings, setMappings] = useState<DepartmentMapping[]>([]);
  const [escalationRules, setEscalationRules] = useState<EscalationRule[]>([]);
  const [loading, setLoading] = useState(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const loadReference = useCallback(async () => {
    try {
      const ref = await apiRequest<{
        departments: Department[];
        categories: Category[];
        mappings: DepartmentMapping[];
        escalationRules: EscalationRule[];
      }>('/api/reference');
      setDepartments(ref.departments);
      setCategories(ref.categories);
      setMappings(ref.mappings);
      setEscalationRules(ref.escalationRules);
    } catch (err) {
      console.error('Failed to load reference data:', err);
    }
  }, []);

  const refreshSession = useCallback(async () => {
    if (!auth.currentUser) return;
    try {
      const me = await apiRequest<{
        user: AppUser;
        effectiveRole: UserRole;
        unreadNotifications: number;
      }>('/api/auth/me');
      setAppUser(me.user);
      setUnreadNotifications(me.unreadNotifications);
      if (me.user.role !== 'admin') {
        setEffectiveRoleState(me.user.role);
        setApiActiveRole(null);
      } else {
        setEffectiveRoleState(me.effectiveRole || 'admin');
      }
      await loadReference();
    } catch (err) {
      console.error('Session refresh failed:', err);
      setAuthError(err instanceof Error ? err.message : 'Unable to load account details.');
    }
  }, [loadReference]);

  const setEffectiveRole = useCallback(
    (role: UserRole) => {
      if (appUser?.role !== 'admin') return;
      setEffectiveRoleState(role);
      setApiActiveRole(role);
    },
    [appUser],
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      setAuthError(null);
      if (user) {
        setLoading(true);
        try {
          const me = await apiRequest<{
            user: AppUser;
            effectiveRole: UserRole;
            unreadNotifications: number;
          }>('/api/auth/me');
          setAppUser(me.user);
          setUnreadNotifications(me.unreadNotifications);
          setEffectiveRoleState(me.user.role);
          setApiActiveRole(me.user.role === 'admin' ? 'admin' : null);
          await loadReference();
        } catch (err) {
          console.error('Failed to sync user session:', err);
          setAuthError(err instanceof Error ? err.message : 'Sign-in verification failed.');
        } finally {
          setLoading(false);
        }
      } else {
        setAppUser(null);
        setApiActiveRole(null);
        setEffectiveRoleState('citizen');
        setLoading(false);
      }
    });
    return () => unsub();
  }, [loadReference]);

  const signIn = async () => {
    setAuthError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.');
    }
  };

  const signOut = async () => {
    await logOut();
    setAppUser(null);
    setApiActiveRole(null);
  };

  return (
    <AuthContext.Provider
      value={{
        firebaseUser,
        appUser,
        effectiveRole,
        setEffectiveRole,
        unreadNotifications,
        departments,
        categories,
        mappings,
        escalationRules,
        loading,
        authError,
        signIn,
        signOut,
        refreshSession,
        refreshReference: loadReference,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
