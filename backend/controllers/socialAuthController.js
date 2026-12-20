const User = require('../models/User');
const { serializeCenter } = require('../utils/serializers');
const { getCenterForUser } = require('../services/centerService');
const { authorizationUrl, createState, exchangeCode, isConfigured, profileFor, verifyState } = require('../services/socialAuthService');
const { createSession, accessToken, setRefreshCookie } = require('./authController');

const supportedProviders = new Set(['google', 'microsoft', 'apple']);

function frontendOrigin() {
  try { return new URL(process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || 'http://localhost:4200').origin; }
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
    const email = String(profile.email).trim().toLowerCase();

    let user = await User.findOne({ email });

    // ✅ NEW: Auto-register if user does not exist
    if (!user) {
      const nameParts = (profile.name || email.split('@')[0]).trim().split(' ');
      const firstName = nameParts[0] || 'User';
      const lastName = nameParts.slice(1).join(' ') || '';
      const fullName = [firstName, lastName].filter(Boolean).join(' ');

      // Generate unique username from email
      const baseUsername = email.split('@')[0].replace(/[^a-z0-9]/gi, '').toLowerCase();
      const existingCount = await User.countDocuments({ username: new RegExp(`^${baseUsername}`, 'i') });
      const username = existingCount > 0 ? `${baseUsername}${existingCount + 1}` : baseUsername;

      user = new User({
        fullName,
        username,
        email,
        printCenterName: `${fullName}'s Print Center`,
        address: 'Please update your address',
        password: require('crypto').randomBytes(32).toString('hex'), // random password
        provider,                      // google / microsoft / apple
        active: true,
      });

      await user.save();
    }

    if (user.active === false) {
      throw new Error('Your account has been deactivated. Please contact support.');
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
