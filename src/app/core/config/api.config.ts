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

// WebSocket/Socket.IO backend URL - in production this should be the Render backend directly
// because Vercel doesn't reliably proxy WebSocket connections.
// Set via environment variable at build time: VITE_WS_BACKEND_URL
export const WS_BACKEND_URL = (typeof process !== 'undefined' && process.env?.['VITE_WS_BACKEND_URL'])
  ? process.env['VITE_WS_BACKEND_URL']
  : '/api'; // fallback to same-origin (works in dev via proxy)

export const apiUrl = (path: string): string =>
  `${API_BASE_URL}/${path.replace(/^\/+/, '')}`;
