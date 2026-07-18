const crypto = require('crypto');
const https = require('https');
const jwt = require('jsonwebtoken');

const stateCookieName = 'scan2print_oauth_state';
const stateCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  maxAge: 10 * 60 * 1000,
  path: '/api/auth/oauth',
};

function callbackBaseUrl() {
  return (process.env.OAUTH_CALLBACK_BASE_URL || `http://localhost:${process.env.PORT || 5000}`).replace(/\/$/, '');
}

function callbackUrl(provider) {
  return `${callbackBaseUrl()}/api/auth/oauth/${provider}/callback`;
}

function providerConfig(provider) {
  if (provider === 'google') {
    return {
      clientId: process.env.GOOGLE_CLIENT_ID,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET,
      authorizeUrl: 'https://accounts.google.com/o/oauth2/v2/auth',
      tokenUrl: 'https://oauth2.googleapis.com/token',
    };
  }

  if (provider === 'microsoft') {
    const tenant = process.env.MICROSOFT_TENANT_ID || 'common';
    return {
      clientId: process.env.MICROSOFT_CLIENT_ID,
      clientSecret: process.env.MICROSOFT_CLIENT_SECRET,
      authorizeUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/authorize`,
      tokenUrl: `https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`,
    };
  }

  if (provider === 'apple') {
    return {
      clientId: process.env.APPLE_CLIENT_ID,
      teamId: process.env.APPLE_TEAM_ID,
      keyId: process.env.APPLE_KEY_ID,
      privateKey: process.env.APPLE_PRIVATE_KEY,
      authorizeUrl: 'https://appleid.apple.com/auth/authorize',
      tokenUrl: 'https://appleid.apple.com/auth/token',
    };
  }

  return null;
}

function isConfigured(provider) {
  const config = providerConfig(provider);
  if (!config?.clientId) return false;
  if (provider === 'apple') return Boolean(config.teamId && config.keyId && config.privateKey);
  return Boolean(config.clientSecret);
}

function encodeQuery(values) {
  return new URLSearchParams(
    Object.entries(values).filter(([, value]) => value !== undefined && value !== null && value !== ''),
  ).toString();
}

function requestJson(target, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const request = https.request(target, { method, headers }, (response) => {
      let raw = '';
      response.setEncoding('utf8');
      response.on('data', (chunk) => { raw += chunk; });
      response.on('end', () => {
        let data = {};
        try { data = raw ? JSON.parse(raw) : {}; } catch { return reject(new Error('The identity provider returned an invalid response.')); }
        if ((response.statusCode || 500) >= 400) return reject(new Error(data.error_description || data.error?.message || data.error || 'The identity provider rejected the request.'));
        return resolve(data);
      });
    });
    request.setTimeout(15_000, () => request.destroy(new Error('The identity provider did not respond in time.')));
    request.on('error', reject);
    if (body) request.write(body);
    request.end();
  });
}

function createState(res, provider) {
  const state = jwt.sign(
    { type: 'oauth-state', provider, nonce: crypto.randomBytes(24).toString('hex') },
    process.env.JWT_SECRET,
    { expiresIn: '10m' },
  );
  res.cookie(stateCookieName, state, stateCookieOptions);
  return state;
}

function verifyState(req, res, provider) {
  const state = String(req.query.state || req.body.state || '');
  const cookieState = String(req.cookies?.[stateCookieName] || '');
  res.clearCookie(stateCookieName, { path: stateCookieOptions.path });
  if (!state || !cookieState || !crypto.timingSafeEqual(Buffer.from(state), Buffer.from(cookieState))) {
    throw new Error('Your sign-in session expired. Please try again.');
  }
  const payload = jwt.verify(state, process.env.JWT_SECRET);
  if (payload.type !== 'oauth-state' || payload.provider !== provider) {
    throw new Error('The sign-in request could not be verified.');
  }
}

function authorizationUrl(provider, state) {
  const config = providerConfig(provider);
  const common = {
    client_id: config.clientId,
    redirect_uri: callbackUrl(provider),
    response_type: 'code',
    state,
  };
  if (provider === 'google') {
    return `${config.authorizeUrl}?${encodeQuery({ ...common, scope: 'openid email profile', prompt: 'select_account' })}`;
  }
  if (provider === 'microsoft') {
    return `${config.authorizeUrl}?${encodeQuery({ ...common, scope: 'openid profile email User.Read', prompt: 'select_account' })}`;
  }
  return `${config.authorizeUrl}?${encodeQuery({ ...common, scope: 'name email', response_mode: 'form_post' })}`;
}

function appleClientSecret(config) {
  const privateKey = crypto.createPrivateKey(config.privateKey.replace(/\\n/g, '\n'));
  return jwt.sign({}, privateKey, {
    algorithm: 'ES256',
    issuer: config.teamId,
    subject: config.clientId,
    audience: 'https://appleid.apple.com',
    expiresIn: '180d',
    keyid: config.keyId,
  });
}

async function exchangeCode(provider, code) {
  const config = providerConfig(provider);
  const body = encodeQuery({
    client_id: config.clientId,
    client_secret: provider === 'apple' ? appleClientSecret(config) : config.clientSecret,
    code,
    grant_type: 'authorization_code',
    redirect_uri: callbackUrl(provider),
  });
  return requestJson(config.tokenUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': Buffer.byteLength(body) },
    body,
  });
}

async function appleProfile(tokenResponse, suppliedUser) {
  const decoded = jwt.decode(tokenResponse.id_token, { complete: true });
  const keyId = decoded?.header?.kid;
  if (!keyId) throw new Error('Apple did not return a verifiable identity token.');
  const jwks = await requestJson('https://appleid.apple.com/auth/keys');
  const jwk = jwks.keys?.find((key) => key.kid === keyId);
  if (!jwk) throw new Error('Apple signing key is unavailable.');
  const verified = jwt.verify(tokenResponse.id_token, crypto.createPublicKey({ key: jwk, format: 'jwk' }), {
    algorithms: ['RS256'], issuer: 'https://appleid.apple.com', audience: providerConfig('apple').clientId,
  });
  const fullName = [suppliedUser?.name?.firstName, suppliedUser?.name?.lastName].filter(Boolean).join(' ');
  return { email: verified.email, name: fullName || verified.email?.split('@')[0] || 'Apple user' };
}

async function profileFor(provider, tokenResponse, suppliedUser) {
  if (provider === 'google') {
    const profile = await requestJson('https://openidconnect.googleapis.com/v1/userinfo', {
      headers: { authorization: `Bearer ${tokenResponse.access_token}` },
    });
    if (!profile.email || profile.email_verified === false) throw new Error('Google did not provide a verified email address.');
    return { email: profile.email, name: profile.name || profile.email.split('@')[0] };
  }

  if (provider === 'microsoft') {
    const profile = await requestJson('https://graph.microsoft.com/v1.0/me?$select=displayName,mail,userPrincipalName', {
      headers: { authorization: `Bearer ${tokenResponse.access_token}` },
    });
    const email = profile.mail || profile.userPrincipalName;
    if (!email) throw new Error('Microsoft did not provide an email address for this account.');
    return { email, name: profile.displayName || email.split('@')[0] };
  }

  return appleProfile(tokenResponse, suppliedUser);
}

module.exports = {
  authorizationUrl,
  createState,
  exchangeCode,
  isConfigured,
  profileFor,
  verifyState,
};
