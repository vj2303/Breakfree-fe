import { API_BASE_URL_WITH_API } from './apiConfig';
import type { Organization } from './activeClient';

type Result<T> = { ok: true; data: T } | { ok: false; message: string };

const call = async <T>(token: string, init: RequestInit, pick: (data: any) => T): Promise<Result<T>> => {
  try {
    const res = await fetch(`${API_BASE_URL_WITH_API}/organizations`, {
      ...init,
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || !body.success) return { ok: false, message: body.message || 'Something went wrong. Try again.' };
    return { ok: true, data: pick(body.data) };
  } catch {
    return { ok: false, message: 'Could not reach the server. Check your connection and try again.' };
  }
};

/** The clients the signed-in person can work in. */
export const listOrganizations = (token: string) =>
  call<Organization[]>(token, { method: 'GET', cache: 'no-store' }, (d) => d.organizations ?? []);

/** Adds a client; Breakfree admins only. */
export const createOrganization = (token: string, input: { name: string; slug: string }) =>
  call<Organization>(token, { method: 'POST', body: JSON.stringify(input) }, (d) => d.organization);
