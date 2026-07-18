const User = require('../models/User');
const { serializeCenter } = require('../utils/serializers');
const { getCenterForUser } = require('../services/centerService');
const { authorizationUrl, createState, exchangeCode, isConfigured, profileFor, verifyState } = require('../services/socialAuthService');
const { createSession, accessToken, setRefreshCookie } = require('./authController');

const supportedProviders = new Set(['google', 'microsoft', 'apple']);

function frontendOrigin() {
  try { return new URL(process.env.FRONTEND_URL || 'http://localhost:4200').origin; }
  catch { return 'http://localhost:4200'; }
}

function socialResult(res, result) {
  const message = JSON.stringify({ source: 'scan2print-social-auth', ...result }).replace(/</g, '\\u003c');
  const targetOrigin = JSON.stringify(frontendOrigin());
  res.status(200)
    .set('Content-Security-Policy', "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'")
    .type('html')
    .send(`<!doctype html><html><head><title>Scan2Print sign-in</title><style>body{font-family:Arial,sans-serif;padding:2rem;color:#172554}p{color:#475569}</style></head><body><h1>Completing sign-in…</h1><p>You can close this window if it stays open.</p><script>const result=${message};if(window.opener){window.opener.postMessage(result,${targetOrigin});window.close();}else{document.body.innerHTML='<h1>Sign-in complete</h1><p>Please return to Scan2Print.</p>';}</script></body></html>`);
}

async function startSocialLogin(req, res) {
  const provider = String(req.params.provider || '').toLowerCase();
  if (!supportedProviders.has(provider)) return socialResult(res, { error: 'This sign-in provider is not supported.' });
  if (!isConfigured(provider)) {
    return socialResult(res, { error: `${provider[0].toUpperCase()}${provider.slice(1)} sign-in has not been configured by this Scan2Print installation.` });
  }
  const state = createState(res, provider);
  return res.redirect(302, authorizationUrl(provider, state));
}

async function finishSocialLogin(req, res) {
  const provider = String(req.params.provider || '').toLowerCase();
  try {
    if (!supportedProviders.has(provider) || !isConfigured(provider)) throw new Error('This sign-in provider is not configured.');
    verifyState(req, res, provider);
    if (req.query.error || req.body.error) throw new Error('The identity provider cancelled or rejected sign-in.');
    const code = String(req.query.code || req.body.code || '');
    if (!code) throw new Error('The identity provider did not return an authorization code.');
    let suppliedUser = null;
    if (req.body.user) {
      try { suppliedUser = typeof req.body.user === 'string' ? JSON.parse(req.body.user) : req.body.user; } catch { suppliedUser = null; }
    }
    const profile = await profileFor(provider, await exchangeCode(provider, code), suppliedUser);
    const user = await User.findOne({ email: String(profile.email).trim().toLowerCase() });
    if (!user || user.active === false) {
      throw new Error('No active Scan2Print account matches this email. Register your print center first, then sign in with this provider.');
    }
    const center = await getCenterForUser(user);
    const session = await createSession(req, user, true);
    setRefreshCookie(res, session.refreshToken, session.expiresAt);
    return socialResult(res, { token: accessToken(user), user: serializeCenter(center, user) });
  } catch (error) {
    return socialResult(res, { error: error.message || 'Social sign-in could not be completed.' });
  }
}

module.exports = { startSocialLogin, finishSocialLogin };
