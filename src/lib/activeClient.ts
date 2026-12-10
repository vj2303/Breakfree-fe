/**
 * The client (organisation) the signed-in person is working in (BREAK-55).
 *
 * The backend limits every request to one client. Breakfree admins choose it
 * with the client switcher; the choice is kept in this browser and sent as a
 * header on every request to the backend, so no screen has to pass it along.
 */
import { API_BASE_URL } from './apiConfig';

export const CLIENT_HEADER = 'x-organization-id';
const STORAGE_KEY = 'activeOrganizationId';

export interface Organization {
  id: string;
  name: string;
  slug: string;
}

const hasStorage = () => typeof window !== 'undefined' && !!window.localStorage;

export const getActiveClientId = (): string | null => (hasStorage() ? localStorage.getItem(STORAGE_KEY) : null);

export const setActiveClientId = (id: string | null): void => {
  if (!hasStorage()) return;
  if (id) localStorage.setItem(STORAGE_KEY, id);
  else localStorage.removeItem(STORAGE_KEY);
};

/** Requests to the backend: this app's /api proxy routes, or the backend directly. */
const goesToBackend = (url: string): boolean => {
  if (url.startsWith('/api/')) return true;
  try {
    const target = new URL(url, window.location.href);
    if (target.origin === window.location.origin) return target.pathname.startsWith('/api/');
    return url.startsWith(API_BASE_URL);
  } catch {
    return false;
  }
};

let installed = false;

/**
 * Adds the active client to every request bound for the backend. Installed
 * once, in the browser. A request that already names a client keeps it.
 */
export const installClientHeader = (): void => {
  if (installed || typeof window === 'undefined') return;
  installed = true;
  const original = window.fetch.bind(window);
  window.fetch = (input: RequestInfo | URL, init?: RequestInit) => {
    const clientId = getActiveClientId();
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    if (!clientId || !goesToBackend(url)) return original(input, init);
    const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
    if (!headers.has(CLIENT_HEADER)) headers.set(CLIENT_HEADER, clientId);
    return original(input, { ...init, headers });
  };
};
