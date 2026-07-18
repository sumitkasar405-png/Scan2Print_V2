/**
 * Keep browser requests on the same origin as the Angular app.
 *
 * During local development `proxy.conf.json` forwards these paths to the
 * Express API on port 5000. In production the reverse proxy should expose the
 * API under the same `/api` path. This avoids hard-coding localhost in the UI
 * and prevents CORS/network failures when the app is deployed elsewhere.
 */
// Always use the origin that served the customer page.  In development the
// Angular proxy carries `/api` and `/socket.io` to port 5000; in production
// the reverse proxy does the same.  Sending LAN phones directly to `:5000`
// made the QR workflow depend on an extra open firewall port even though the
// page itself was reachable through the frontend on `:4200`.
export const API_BASE_URL = '/api';

export const apiUrl = (path: string): string =>
  `${API_BASE_URL}/${path.replace(/^\/+/, '')}`;
