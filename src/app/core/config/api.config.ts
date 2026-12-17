export const API_BASE_URL = '/api';

export const WS_BACKEND_URL = (() => {
  const hostname = typeof window !== 'undefined' ? window.location.hostname : 'localhost';

  // localhost and private Wi-Fi/LAN addresses use your local backend
  const isLocal = hostname === 'localhost' ||
    /^(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(hostname);

  return isLocal ? '/api' : 'https://scan2print-backend-g1ni.onrender.com';
})();

export const apiUrl = (path: string): string =>
  `${API_BASE_URL}/${path.replace(/^\/+/, '')}`;