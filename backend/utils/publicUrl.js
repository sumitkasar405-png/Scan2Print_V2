const os = require('os');

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

function trimTrailingSlash(value) {
  return String(value || '').trim().replace(/\/+$/, '');
}

function isLoopbackUrl(value) {
  try {
    return LOOPBACK_HOSTS.has(new URL(value).hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isPrivateIpv4(address) {
  const octets = address.split('.').map(Number);
  return octets.length === 4 && (
    octets[0] === 10 ||
    octets[0] === 192 && octets[1] === 168 ||
    octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31
  );
}

function localNetworkAddress() {
  return localNetworkAddresses()[0] || '';
}

function localNetworkAddresses() {
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((network) => network && network.family === 'IPv4' && !network.internal)
    .map((network) => network.address);
  return [...new Set(addresses.filter(isPrivateIpv4))];
}

/**
 * URL encoded in customer QR codes. PUBLIC_APP_URL is the explicit production
 * override. In local development, a LAN address is used so another phone on
 * the same Wi-Fi does not try to open its own localhost.
 */
function publicFrontendUrl() {
  const configured = trimTrailingSlash(process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL);
  if (configured && !isLoopbackUrl(configured)) return configured;

  const host = String(process.env.PUBLIC_LAN_HOST || localNetworkAddress()).trim();
  if (host) return `http://${host}:${Number(process.env.PUBLIC_FRONTEND_PORT || 4200)}`;

  return configured || 'http://localhost:4200';
}

function publicUploadUrl(centerCode) {
  return `${publicFrontendUrl()}/s/${encodeURIComponent(String(centerCode).trim().toUpperCase())}`;
}

function allowedBrowserOrigins() {
  const configured = String(process.env.CORS_ORIGIN || process.env.FRONTEND_URL || '').split(',').map(trimTrailingSlash).filter(Boolean);
  const frontendPort = Number(process.env.PUBLIC_FRONTEND_PORT || 4200);
  const localLanOrigins = localNetworkAddresses().map((host) => `http://${host}:${frontendPort}`);
  return [...new Set([...configured, ...localLanOrigins, publicFrontendUrl(), 'http://localhost:4200'])];
}

function isAllowedBrowserOrigin(origin, allowedOrigins = allowedBrowserOrigins()) {
  if (!origin) return true;
  if (allowedOrigins.includes(trimTrailingSlash(origin))) return true;

  // A print center may be opened from any private LAN address. The backend
  // cannot discover the customer's browser IP (especially when hosted on
  // Render), so allow only private IPv4 HTTP origins, never public origins.
  try {
    const url = new URL(origin);
    if (url.protocol !== 'http:') return false;
    return isPrivateIpv4(url.hostname);
  } catch {
    return false;
  }
}

module.exports = { publicFrontendUrl, publicUploadUrl, allowedBrowserOrigins, isAllowedBrowserOrigin, isLoopbackUrl };
