// src/middleware/auth.ts
import type { Request, Response, NextFunction } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { eq } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { citizenProfiles, officers, users } from '../db/schema.ts';

export type UserRole = 'citizen' | 'officer' | 'admin';

export interface AppUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  preferredLanguage: string;
  phone: string | null;
  officerProfile: {
    id: number;
    departmentId: number;
    employeeCode: string;
    designation: string;
    jurisdictionZone: string;
    jurisdictionType: string;
    isSenior: boolean;
  } | null;
}

export interface AuthRequest extends Request {
  firebaseUser?: DecodedIdToken;
  appUser?: AppUser;
  // Admins can optionally pass X-Active-Role to preview Citizen/Officer views safely
  effectiveRole?: UserRole;
}

// First-run owner email configured for initial admin bootstrap
const INITIAL_ADMIN_EMAIL = (process.env['INITIAL_ADMIN_EMAIL'] || '').trim().toLowerCase();

export async function syncAppUser(decoded: DecodedIdToken): Promise<AppUser> {
  const email = (decoded.email ?? '').trim().toLowerCase();
  const fullName = decoded.name?.trim() || email.split('@')[0] || 'Civic User';

  const existing = await db.select().from(users).where(eq(users.uid, decoded.uid)).limit(1);

  let row = existing[0];
  if (!row) {
    // Check if there are any existing non-demo admin users; first real account becomes admin
    const allAdmins = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.role, 'admin'))
      .limit(20);
    const nonDemoUsers = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.isDemo, false))
      .limit(5);

    const shouldBeAdmin =
      (INITIAL_ADMIN_EMAIL && email === INITIAL_ADMIN_EMAIL) ||
      nonDemoUsers.length === 0 ||
      allAdmins.length === 0;

    const assignedRole: UserRole = shouldBeAdmin ? 'admin' : 'citizen';

    const inserted = await db
      .insert(users)
      .values({
        uid: decoded.uid,
        email,
        fullName,
        role: assignedRole,
        preferredLanguage: 'en',
        isDemo: false,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, fullName, updatedAt: new Date() },
      })
      .returning();
    row = inserted[0];

    await db
      .insert(citizenProfiles)
      .values({
        userId: row.id,
        preferredLanguage: 'en',
        localityType: 'urban_municipal',
      })
      .onConflictDoNothing();
  }

  const officerRows = await db
    .select()
    .from(officers)
    .where(eq(officers.userId, row.id))
    .limit(1);

  return {
    id: row.id,
    uid: row.uid,
    email: row.email,
    fullName: row.fullName,
    role: row.role as UserRole,
    preferredLanguage: row.preferredLanguage,
    phone: row.phone,
    officerProfile: officerRows[0]
      ? {
          id: officerRows[0].id,
          departmentId: officerRows[0].departmentId,
          employeeCode: officerRows[0].employeeCode,
          designation: officerRows[0].designation,
          jurisdictionZone: officerRows[0].jurisdictionZone,
          jurisdictionType: officerRows[0].jurisdictionType,
          isSenior: officerRows[0].isSenior,
        }
      : null,
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Authentication required. Please sign in.' });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: 'Empty authentication token.' });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.firebaseUser = decoded;
    const appUser = await syncAppUser(decoded);
    req.appUser = appUser;

    // Only real DB admins may switch preview workspace mode
    const requestedView = req.headers['x-active-role'];
    if (
      appUser.role === 'admin' &&
      (requestedView === 'citizen' || requestedView === 'officer' || requestedView === 'admin')
    ) {
      req.effectiveRole = requestedView;
    } else {
      req.effectiveRole = appUser.role;
    }
    next();
  } catch (error) {
    console.error('Auth verification failed:', error);
    res.status(401).json({ error: 'Invalid or expired sign-in session.' });
  }
};

export const requireRole = (...allowed: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction): void => {
    if (!req.appUser) {
      res.status(401).json({ error: 'Authentication required.' });
      return;
    }
    if (!allowed.includes(req.appUser.role)) {
      res.status(403).json({ error: 'You do not have permission for this action.' });
      return;
    }
    next();
  };
};
