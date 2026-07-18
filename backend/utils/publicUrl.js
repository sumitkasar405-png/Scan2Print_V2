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
  const addresses = Object.values(os.networkInterfaces())
    .flat()
    .filter((network) => network && network.family === 'IPv4' && !network.internal)
    .map((network) => network.address);
  return addresses.find(isPrivateIpv4) || addresses[0] || '';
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
  return [...new Set([...configured, publicFrontendUrl(), 'http://localhost:4200'])];
}

module.exports = { publicFrontendUrl, publicUploadUrl, allowedBrowserOrigins, isLoopbackUrl };
