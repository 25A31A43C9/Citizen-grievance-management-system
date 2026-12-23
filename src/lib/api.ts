import { authFetch } from './firebase.ts';
import type { UserRole } from '../types.ts';

let activeRoleHeader: UserRole | null = null;

export function setApiActiveRole(role: UserRole | null): void {
  activeRoleHeader = role;
}

export async function apiRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (activeRoleHeader) {
    headers.set('X-Active-Role', activeRoleHeader);
  }
  const res = await authFetch(path, { ...init, headers });
  const contentType = res.headers.get('content-type') || '';
  const payload = contentType.includes('application/json') ? await res.json() : await res.text();

  if (!res.ok) {
    const errMsg =
      typeof payload === 'object' && payload !== null && 'error' in payload
        ? String((payload as { error: unknown }).error)
        : `Request failed (${res.status})`;
    throw new Error(errMsg);
  }
  return payload as T;
}

export async function fetchAuthorizedMediaBlobUrl(url: string): Promise<string> {
  const headers = new Headers();
  if (activeRoleHeader) {
    headers.set('X-Active-Role', activeRoleHeader);
  }
  const res = await authFetch(url, { headers });
  if (!res.ok) {
    throw new Error('Failed to load protected media.');
  }
  const blob = await res.blob();
  return URL.createObjectURL(blob);
}
