/**
 * For this app's /api proxy routes: passes the client the browser chose on
 * to the backend (BREAK-55), alongside the Authorization header.
 */
import { CLIENT_HEADER } from './activeClient';

export const clientHeader = (request: Request): Record<string, string> => {
  const id = request.headers.get(CLIENT_HEADER);
  return id ? { [CLIENT_HEADER]: id } : {};
};
