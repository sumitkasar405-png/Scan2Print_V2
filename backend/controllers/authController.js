// ============================================================
// authController.js  — Scan2Print
// Added methods:
//   requestPasswordResetOtp  → POST /auth/forgot-password-otp
//   verifyPasswordResetOtp   → POST /auth/verify-otp
//   resetPasswordWithOtp     → POST /auth/reset-password-otp
// Original forgotPassword (email link) kept unchanged.
// ============================================================

const bcrypt        = require('bcryptjs');
const jwt           = require('jsonwebtoken');
const crypto        = require('crypto');
const User          = require('../models/User');
const Session       = require('../models/Session');
const PasswordReset = require('../models/PasswordReset');
const asyncHandler  = require('../utils/asyncHandler');
const ApiError      = require('../utils/apiError');
const { sendPasswordReset } = require('../services/emailService');
const { sendOtp, verifyOtp } = require('../services/otpService');
const { serializeCenter }   = require('../utils/serializers');
const { publicFrontendUrl } = require('../utils/publicUrl');
const { getCenterForUser }  = require('../services/centerService');

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('hex');
}

// Shared by password and social login flows. Social OAuth must create the
// same refresh session and access token as the normal login endpoint.
async function createSession(req, user, rememberMe = true) {
  const refreshToken = randomToken(40);
  const expiresAt = new Date(Date.now() + (rememberMe ? 30 : 1) * 24 * 60 * 60 * 1000);
  await Session.create({ userId: user._id, tokenHash: refreshToken, expiresAt });
  return { refreshToken, expiresAt };
}

function accessToken(user) {
  return jwt.sign(
    { userId: user._id, role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: process.env.JWT_EXPIRES_IN || '24h' }
  );
}

function setRefreshCookie(res, token, expiresAt) {
  res.cookie('scan2print_refresh', token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === 'production',
    sameSite: 'lax',
    expires: expiresAt,
    path: '/api/auth'
  });
}

// ===== In-memory map: mobile → { userId, verified } =====
// After OTP is verified we store the userId here so resetPasswordWithOtp
// can change the password without sending the userId in plaintext.
const verifiedResets = new Map();


// ================= REGISTER =================

const registerUser = asyncHandler(async (req, res) => {
  const { fullName, username, mobile, email, printCenterName, address, password } = req.body;

  if (![fullName, username, mobile, email, printCenterName, address, password].every(
    (v) => String(v || '').trim()
  )) throw new ApiError(400, 'All registration fields are required.');

  const normalized = {
    email:    String(email).trim().toLowerCase(),
    username: String(username).trim().toLowerCase(),
    mobile:   String(mobile).trim()
  };

  const existing = await User.findOne({
    $or: [
      { email:    normalized.email    },
      { username: normalized.username },
      { mobile:   normalized.mobile   }
    ]
  });

  if (existing) {
    if (existing.email    === normalized.email)    throw new ApiError(409, 'Email is already registered.');
    if (existing.username === normalized.username) throw new ApiError(409, 'Username is already taken.');
    if (existing.mobile   === normalized.mobile)   throw new ApiError(409, 'Mobile number is already registered.');
  }

  const passwordHash = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 12));
  const { generateCenterCode } = require('../utils/ids');
  const { publicUploadUrl }    = require('../utils/publicUrl');
  const { generateQRCode }     = require('../services/qrService');

  let user;
  let centerCode;
  // Center codes are generated from a counter, but retry defensively if an
  // old database or concurrent deployment produces a rare unique-key race.
  for (let attempt = 0; attempt < 3; attempt += 1) {
    centerCode = await generateCenterCode();
    try {
      user = await User.create({
        fullName:        String(fullName).trim(),
        username:        normalized.username,
        mobile:          normalized.mobile,
        email:           normalized.email,
        printCenterName: String(printCenterName).trim(),
        address:         String(address).trim(),
        password:        passwordHash,
        centerCode,
        uploadUrl: publicUploadUrl(centerCode),
        role: 'owner'
      });
      break;
    } catch (err) {
      if (err.code !== 11000) throw err;
      const duplicateFields = Object.keys(err.keyPattern || err.keyValue || {});
      if (duplicateFields.length === 1 && duplicateFields[0] === 'centerCode' && attempt < 2) continue;
      const duplicateField = duplicateFields[0];
      const duplicateMessages = {
        email: 'Email is already registered.',
        username: 'Username is already taken.',
        mobile: 'Mobile number is already registered.'
      };
      throw new ApiError(409, duplicateMessages[duplicateField] || 'Those registration details are already in use.');
    }
  }

  // Create or get the PrintCenter first so the QR code is associated with the correct centerId
  const center = await getCenterForUser(user);

  const qrResult = await generateQRCode(center._id, centerCode).catch(() => null);

  res.status(201).json({
    success: true,
    message: 'Print center registered successfully.',
    user: serializeCenter(center, user),
    qr: qrResult
      ? { url: qrResult.url, image: qrResult.qrCodeImage || '' }
      : { url: publicUploadUrl(centerCode), image: '' }
  });
});


// ================= LOGIN =================

const loginUser = asyncHandler(async (req, res) => {
  const email    = String(req.body.email    || '').trim().toLowerCase();
  const password = String(req.body.password || '');

  const user = await User.findOne({ email }).select('+password');
  if (!user) throw new ApiError(401, 'Invalid email address or password.');

  const match = await bcrypt.compare(password, user.password);
  if (!match) throw new ApiError(401, 'Invalid email address or password.');

  const token = jwt.sign(
    { userId: user._id, role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );

  const refreshToken = randomToken(40);
  // These operations do not depend on each other. Running them together
  // removes one full database round-trip from every normal login.
  const [, center] = await Promise.all([
    Session.create({
      userId:    user._id,
      tokenHash: refreshToken,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000)
    }),
    getCenterForUser(user)
  ]);

  res.json({
    success: true,
    token,
    refreshToken,
    user: serializeCenter(center, user)
  });
});


// ================= REFRESH TOKEN =================

const refreshAccessToken = asyncHandler(async (req, res) => {
  const incoming = String(req.body.refreshToken || '');
  if (!incoming) throw new ApiError(401, 'Refresh token required.');

  const session = await Session.findOne({
    tokenHash: incoming,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  });
  if (!session) throw new ApiError(401, 'Session expired. Please sign in again.');

  const user = await User.findById(session.userId);
  if (!user) throw new ApiError(401, 'User not found.');

  const token = jwt.sign(
    { userId: user._id, role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );

  res.json({ success: true, token });
});


// ================= LOGOUT =================

const logoutUser = asyncHandler(async (req, res) => {
  const incoming = String(req.body.refreshToken || '');
  if (incoming) {
    await Session.updateOne({ tokenHash: incoming }, { revokedAt: new Date() });
  }
  res.json({ success: true, message: 'Logged out.' });
});


// ================= GET PROFILE =================

const getProfile = asyncHandler(async (req, res) => {
  res.json({ success: true, user: serializeCenter(req.center, req.user) });
});


// ================= VERIFY TOKEN =================

const verifyToken = asyncHandler(async (req, res) => {
  res.json({ success: true, user: serializeCenter(req.center, req.user) });
});


// ================= FORGOT PASSWORD (email link — original, unchanged) =================

const forgotPassword = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user  = email ? await User.findOne({ email }) : null;

  if (user) {
    const token = randomToken(32);
    await PasswordReset.deleteMany({ userId: user._id, usedAt: null });
    await PasswordReset.create({
      userId:    user._id,
      tokenHash: token,
      expiresAt: new Date(Date.now() + 30 * 60 * 1000)
    });

    const resetBase = (
      process.env.PASSWORD_RESET_URL || `${publicFrontendUrl()}/reset-password`
    ).replace(/\/$/, '');

    try {
      await sendPasswordReset({
        to:       user.email,
        name:     user.fullName,
        resetUrl: `${resetBase}?token=${encodeURIComponent(token)}`
      });
    } catch (error) {
      // Do not expose provider responses (which may contain internal details)
      // to the browser. Gmail 535 errors are configuration failures, not a
      // problem with the user's Scan2Print password.
      console.error('[AUTH] Password reset email failed:', error.message);
      throw new ApiError(503, 'Password recovery email is temporarily unavailable. Please contact the administrator.');
    }

    console.log(`Password reset email sent to ${user.email}`);
  }

  // Always respond the same way — don't reveal if email exists
  res.json({
    success: true,
    message: 'If that email is registered, password reset instructions have been sent.'
  });
});


// ================= RESET PASSWORD (email token — original, unchanged) =================

const resetPassword = asyncHandler(async (req, res) => {
  const token    = String(req.body.token    || '');
  const password = String(req.body.password || '');

  if (!token || password.length < 8)
    throw new ApiError(400, 'A valid reset token and an 8-character password are required.');

  const reset = await PasswordReset.findOne({ tokenHash: token, usedAt: null });
  if (!reset) throw new ApiError(400, 'Reset token is invalid or expired.');

  const user = await User.findById(reset.userId);
  if (!user) throw new ApiError(400, 'Reset token is invalid.');

  user.password          = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 12));
  user.passwordChangedAt = new Date();
  reset.usedAt           = new Date();

  await Promise.all([user.save(), reset.save()]);

  res.json({ success: true, message: 'Password reset successfully. Please sign in.' });
});


// ================= STEP 1: REQUEST OTP =================
// POST /api/auth/forgot-password-otp
// Body: { email, mobile }
// Verifies that email + mobile belong to the same account,
// then sends a 6-digit OTP to the registered mobile number.

const requestPasswordResetOtp = asyncHandler(async (req, res) => {
  const email  = String(req.body.email  || '').trim().toLowerCase();
  const mobile = String(req.body.mobile || '').trim();

  if (!email || !mobile)
    throw new ApiError(400, 'Email address and mobile number are required.');

  // Look up user by email — mobile is used as a second verification factor
  const user = await User.findOne({ email });

  // Normalise both sides for comparison: strip everything but digits, then
  // compare the last 10 digits. This makes "9876543210", "+919876543210",
  // "919876543210" and "09876543210" all match the same stored number,
  // instead of only the exact "91xxxxxxxxxx" pattern handled before.
  const normalise = (m) => {
    const digits = String(m || '').replace(/\D/g, '');
    return digits.length > 10 ? digits.slice(-10) : digits;
  };

  const inputMobileNorm = normalise(mobile);
  const storedMobileNorm = user ? normalise(user.mobile) : '';

  if (!user || !storedMobileNorm || inputMobileNorm !== storedMobileNorm) {
    // BUG FIX: this used to return `success: true` here even on a mismatch
    // (to avoid leaking which field was wrong), which made the frontend
    // silently advance to the OTP screen with no OTP ever having been sent —
    // the person would then always fail at the OTP step with no way to tell
    // why. A clear, honest error lets them fix the mobile number right away.
    throw new ApiError(
      400,
      'The email and mobile number do not match our records. Please check both and try again.'
    );
  }

  // Send OTP to the mobile stored in DB (not to the input — avoids redirect)
  const { sent } = await sendOtp(user.mobile);

  console.log(`[OTP] Password reset OTP ${sent ? 'sent via SMS' : 'generated (no SMS key)'} for ${user.email}`);

  res.json({
    success: true,
    message: 'OTP sent to your registered mobile number.',
    // In development, expose maskedMobile so the UI can confirm which number
    maskedMobile: user.mobile.replace(/(\d{2})\d+(\d{2})/, '$1******$2')
  });
});


// ================= STEP 2: VERIFY OTP =================
// POST /api/auth/verify-otp
// Body: { email, otp }
// Verifies the OTP. On success returns a short-lived resetToken
// that the frontend uses in step 3 to change the password.

const verifyPasswordResetOtp = asyncHandler(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const otp   = String(req.body.otp   || '').trim();

  if (!email || !otp)
    throw new ApiError(400, 'Email and OTP are required.');

  const user = await User.findOne({ email });
  if (!user) throw new ApiError(400, 'Invalid request.');

  const result = verifyOtp(user.mobile, otp);
  if (!result.valid) throw new ApiError(400, result.reason);

  // OTP is correct — generate a short-lived reset token
  // and store userId in memory so step 3 can use it
  const resetToken = randomToken(24);
  verifiedResets.set(resetToken, {
    userId:    String(user._id),
    expiresAt: Date.now() + 15 * 60 * 1000 // 15 minutes
  });

  res.json({
    success:    true,
    message:    'OTP verified successfully.',
    resetToken              // sent to frontend, used in step 3
  });
});


// ================= STEP 3: RESET PASSWORD WITH OTP TOKEN =================
// POST /api/auth/reset-password-otp
// Body: { resetToken, password }
// Uses the resetToken from step 2 to identify the user and set new password.

const resetPasswordWithOtp = asyncHandler(async (req, res) => {
  const resetToken = String(req.body.resetToken || '');
  const password   = String(req.body.password   || '');

  if (!resetToken || password.length < 8)
    throw new ApiError(400, 'Reset token and a minimum 8-character password are required.');

  const record = verifiedResets.get(resetToken);

  if (!record || Date.now() > record.expiresAt) {
    verifiedResets.delete(resetToken);
    throw new ApiError(400, 'Reset session expired. Please start over.');
  }

  const user = await User.findById(record.userId);
  if (!user) throw new ApiError(400, 'User not found.');

  user.password          = await bcrypt.hash(password, Number(process.env.BCRYPT_ROUNDS || 12));
  user.passwordChangedAt = new Date();
  await user.save();

  // Clean up
  verifiedResets.delete(resetToken);

  res.json({
    success: true,
    message: 'Password reset successfully! You can now sign in with your new password.'
  });
});


// ================= GET SESSIONS =================

const getSessions = asyncHandler(async (req, res) => {
  const sessions = await Session.find({
    userId:    req.user._id,
    revokedAt: null,
    expiresAt: { $gt: new Date() }
  }).select('-tokenHash').sort({ createdAt: -1 });

  res.json({ success: true, sessions });
});


// ================= EXPORTS =================

module.exports = {
  createSession,
  accessToken,
  setRefreshCookie,
  registerUser,
  loginUser,
  refreshAccessToken,
  logoutUser,
  getProfile,
  verifyToken,
  forgotPassword,
  resetPassword,
  requestPasswordResetOtp,
  verifyPasswordResetOtp,
  resetPasswordWithOtp,
  getSessions
};
