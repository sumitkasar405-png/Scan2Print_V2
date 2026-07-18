const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const Owner = require('../models/Owner');
const PrintCenter = require('../models/PrintCenter');
const Settings = require('../models/Settings');
const Subscription = require('../models/Subscription');
const Session = require('../models/Session');
const PasswordReset = require('../models/PasswordReset');
const QRCode = require('../models/QRCode');
const { nextPublicId } = require('../utils/ids');
const { randomToken, hashToken } = require('../utils/crypto');
const { serializeCenter } = require('../utils/serializers');
const { generateQrForCenter } = require('../services/qrService');
const { getCenterForUser } = require('../services/centerService');
const { publicFrontendUrl, publicUploadUrl } = require('../utils/publicUrl');
const { sendPasswordReset } = require('../services/emailService');
const { recordActivity, recordAudit } = require('../services/auditService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

function accessToken(user) {
  return jwt.sign({ sub: String(user._id), email: user.email, role: user.role, type: 'access' }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES_IN || '15m' });
}

async function createSession(req, user, rememberMe = false) {
  const refreshToken = randomToken(48);
  const days = rememberMe ? 90 : 30;
  const expiresAt = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  await Session.create({ userId: user._id, tokenHash: hashToken(refreshToken), expiresAt, ipAddress: req.ip || '', userAgent: req.get('user-agent') || '' });
  return { refreshToken, expiresAt };
}

function setRefreshCookie(res, refreshToken, expiresAt) {
  res.cookie('scan2print_refresh', refreshToken, {
    httpOnly: true, secure: process.env.NODE_ENV === 'production', sameSite: 'lax', expires: expiresAt, path: '/api/auth',
  });
}

const registerUser = asyncHandler(async (req, res) => {
  const { fullName, username, mobile, email, printCenterName, address, password } = req.body;
  if (![fullName, username, mobile, email, printCenterName, address, password].every((value) => String(value || '').trim())) throw new ApiError(400, 'All registration fields are required.');
  if (String(password).length < 8) throw new ApiError(400, 'Password must be at least 8 characters long.');
  const normalized = { email: String(email).trim().toLowerCase(), username: String(username).trim(), mobile: String(mobile).trim() };
  const existing = await User.findOne({ $or: [{ email: normalized.email }, { username: normalized.username }, { mobile: normalized.mobile }] });
  if (existing) throw new ApiError(409, existing.email === normalized.email ? 'Email address is already registered.' : existing.username === normalized.username ? 'Username is already taken.' : 'Mobile number is already registered.');

  const passwordHash = await bcrypt.hash(String(password), Number(process.env.BCRYPT_ROUNDS || 12));
  const { value: shopId } = await nextPublicId('shop', 'PRT');
  const centerCode = shopId;
  let user;
  let center;
  let subscription;
  let qr;
  try {
    user = await User.create({ fullName: String(fullName).trim(), username: normalized.username, mobile: normalized.mobile, email: normalized.email, printCenterName: String(printCenterName).trim(), address: String(address).trim(), password: passwordHash, centerCode, uploadUrl: publicUploadUrl(centerCode), role: 'owner' });
    center = await PrintCenter.create({ ownerId: user._id, shopId, centerCode, name: String(printCenterName).trim(), address: String(address).trim(), uploadUrl: publicUploadUrl(centerCode) });
    subscription = await Subscription.create({ centerId: center._id, plan: 'trial', status: 'trial', startsAt: new Date(), expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000), limits: { uploadBytes: 25 * 1024 * 1024 } });
    await Promise.all([
      Owner.create({
        userId: user._id,
        ownerName: user.fullName,
        shopName: center.name,
        email: user.email,
        passwordHash,
        phone: user.mobile,
        address: user.address,
        subscriptionId: subscription._id,
      }),
      Settings.create({ centerId: center._id, autoDeleteMinutes: 5, general: { timeZone: 'Asia/Kolkata' }, security: { preventFileDownload: true } }),
      User.updateOne({ _id: user._id }, { $set: { printCenterId: center._id } }),
      PrintCenter.updateOne({ _id: center._id }, { $set: { subscriptionId: subscription._id } }),
    ]);
    user.printCenterId = center._id;
    qr = await generateQrForCenter(center);
    await recordActivity({ centerId: center._id, actorId: user._id, type: 'center.registered', message: 'Print center registered.', metadata: { shopId } });
    return res.status(201).json({ success: true, message: 'Print center registered successfully.', user: serializeCenter(center, user), qr: { id: qr.qrId, image: qr.dataUrl, url: qr.publicUrl } });
  } catch (error) {
    await Promise.all([
      user ? Owner.deleteOne({ userId: user._id }) : Promise.resolve(),
      qr ? QRCode.deleteOne({ _id: qr._id }) : Promise.resolve(),
      center ? Settings.deleteOne({ centerId: center._id }) : Promise.resolve(),
      center ? PrintCenter.deleteOne({ _id: center._id }) : Promise.resolve(),
      subscription ? Subscription.deleteOne({ _id: subscription._id }) : Promise.resolve(),
      user ? User.deleteOne({ _id: user._id }) : Promise.resolve(),
    ]);
    throw error;
  }
});

const loginUser = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!email || !password) throw new ApiError(400, 'Email and password are required.');
  const user = await User.findOne({ email });
  if (!user || !(await user.comparePassword(password)) || user.active === false) throw new ApiError(401, 'Invalid email or password.');
  const center = await getCenterForUser(user);
  const session = await createSession(req, user, Boolean(req.body.rememberMe));
  setRefreshCookie(res, session.refreshToken, session.expiresAt);
  await recordActivity({ centerId: center._id, actorId: user._id, type: 'auth.login', message: 'Owner signed in.' });
  res.status(200).json({ success: true, message: 'Login successful.', token: accessToken(user), refreshToken: session.refreshToken, refreshExpiresAt: session.expiresAt, user: serializeCenter(center, user) });
});

const refreshAccessToken = asyncHandler(async (req, res) => {
  const refreshToken = req.body.refreshToken || req.cookies?.scan2print_refresh;
  if (!refreshToken) throw new ApiError(401, 'Refresh token is required.');
  const session = await Session.findOne({ tokenHash: hashToken(refreshToken), revokedAt: null, expiresAt: { $gt: new Date() } });
  if (!session) throw new ApiError(401, 'Refresh token is invalid or expired.');
  const user = await User.findById(session.userId);
  if (!user || user.active === false) throw new ApiError(401, 'Session is no longer valid.');
  session.revokedAt = new Date(); await session.save();
  const replacement = await createSession(req, user, true);
  setRefreshCookie(res, replacement.refreshToken, replacement.expiresAt);
  res.json({ success: true, token: accessToken(user), refreshToken: replacement.refreshToken, refreshExpiresAt: replacement.expiresAt });
});

const logoutUser = asyncHandler(async (req, res) => {
  const refreshToken = req.body.refreshToken || req.cookies?.scan2print_refresh;
  if (refreshToken) await Session.updateOne({ tokenHash: hashToken(refreshToken), revokedAt: null }, { $set: { revokedAt: new Date() } });
  res.clearCookie('scan2print_refresh', { path: '/api/auth' });
  if (req.user && req.center) await recordActivity({ centerId: req.center._id, actorId: req.user._id, type: 'auth.logout', message: 'Owner signed out.' });
  res.json({ success: true, message: 'Logged out successfully.' });
});

const getProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, message: 'Profile fetched successfully.', user: serializeCenter(req.center, req.user) });
});

const verifyToken = asyncHandler(async (req, res) => {
  res.json({ success: true, user: serializeCenter(req.center, req.user) });
});

const forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = email ? await User.findOne({ email }) : null;
  if (user) {
    const token = randomToken(32);
    await PasswordReset.deleteMany({ userId: user._id, usedAt: null });
    await PasswordReset.create({ userId: user._id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + 30 * 60 * 1000) });
    const resetBase = (process.env.PASSWORD_RESET_URL || `${publicFrontendUrl()}/reset-password`).replace(/\/$/, '');
    await sendPasswordReset({ to: user.email, name: user.fullName, resetUrl: `${resetBase}?token=${encodeURIComponent(token)}` });
  }
  res.json({ success: true, message: 'If that email is registered, password reset instructions have been sent.' });
});

const resetPassword = asyncHandler(async (req, res) => {
  const token = String(req.body.token || ''); const password = String(req.body.password || '');
  if (!token || password.length < 8) throw new ApiError(400, 'A valid reset token and an 8-character password are required.');
  const reset = await PasswordReset.findOne({ tokenHash: hashToken(token), usedAt: null, expiresAt: { $gt: new Date() } });
  if (!reset) throw new ApiError(400, 'Reset token is invalid or expired.');
  const user = await User.findById(reset.userId);
  if (!user) throw new ApiError(400, 'Reset token is invalid.');
  user.password = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 12)); user.passwordChangedAt = new Date();
  reset.usedAt = new Date();
  await Promise.all([user.save(), reset.save(), Session.updateMany({ userId: user._id, revokedAt: null }, { $set: { revokedAt: new Date() } })]);
  res.json({ success: true, message: 'Password reset successfully. Please sign in.' });
});

const getSessions = asyncHandler(async (req, res) => {
  const sessions = await Session.find({ userId: req.user._id, revokedAt: null, expiresAt: { $gt: new Date() } }).select('-tokenHash').sort({ createdAt: -1 });
  res.json({ success: true, sessions });
});

module.exports = {
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  getProfile,
  verifyToken,
  forgotPassword,
  resetPassword,
  getSessions,
  // Reused by the server-side OAuth callbacks so social and password sign-in
  // create exactly the same signed session shape.
  accessToken,
  createSession,
  setRefreshCookie,
};
