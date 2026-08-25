const express       = require('express');
const { body }      = require('express-validator');
const router        = express.Router();

// ================= CONTROLLERS =================

const {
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
} = require('../controllers/authController');

// ================= MIDDLEWARE =================

const authMiddleware = require('../middleware/authMiddleware');
const validate       = require('../middleware/validateMiddleware');
const { startSocialLogin, finishSocialLogin } = require('../controllers/socialAuthController');


// ================= REGISTER =================

router.post(
  '/register',
  [
    body('fullName').trim().isLength({ min: 2 }).withMessage('Full name is required.'),
    body('username').trim().isLength({ min: 3, max: 50 }).withMessage('Username must be 3–50 characters.'),
    body('mobile').trim().isLength({ min: 7, max: 20 }).withMessage('A valid phone number is required.'),
    body('email').trim().isEmail().normalizeEmail().withMessage('A valid email is required.'),
    body('printCenterName').trim().isLength({ min: 2 }).withMessage('Print center name is required.'),
    body('address').trim().isLength({ min: 3 }).withMessage('Address is required.'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters.')
  ],
  validate,
  registerUser
);


// ================= SOCIAL OAUTH =================

router.get('/oauth/:provider', startSocialLogin);
router.get('/oauth/:provider/callback', finishSocialLogin);
router.post('/oauth/:provider/callback', finishSocialLogin);


// ================= LOGIN =================

router.post(
  '/login',
  [
    body('email').trim().isEmail().normalizeEmail(),
    body('password').isString().notEmpty()
  ],
  validate,
  loginUser
);

router.post('/refresh', refreshAccessToken);
router.post('/logout', authMiddleware, logoutUser);


// ================= PASSWORD RESET — EMAIL LINK (original) =================

router.post(
  '/forgot-password',
  [body('email').trim().isEmail().normalizeEmail()],
  validate,
  forgotPassword
);

router.post(
  '/reset-password',
  [
    body('token').isString().notEmpty(),
    body('password').isLength({ min: 8 })
  ],
  validate,
  resetPassword
);


// ================= PASSWORD RESET — OTP VIA SMS (new) =================
//
// Full 3-step flow:
//
// Step 1 → POST /api/auth/forgot-password-otp
//           Body: { email, mobile }
//           Verifies identity, sends OTP to registered mobile
//
// Step 2 → POST /api/auth/verify-otp
//           Body: { email, otp }
//           Verifies OTP, returns a short-lived resetToken
//
// Step 3 → POST /api/auth/reset-password-otp
//           Body: { resetToken, password }
//           Changes the password using the resetToken from step 2

router.post(
  '/forgot-password-otp',
  [
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email required.'),
    body('mobile').trim().isLength({ min: 7, max: 15 }).withMessage('Valid mobile number required.')
  ],
  validate,
  requestPasswordResetOtp
);

router.post(
  '/verify-otp',
  [
    body('email').trim().isEmail().normalizeEmail().withMessage('Valid email required.'),
    body('otp').trim().isLength({ min: 4, max: 8 }).withMessage('Valid OTP required.')
  ],
  validate,
  verifyPasswordResetOtp
);

router.post(
  '/reset-password-otp',
  [
    body('resetToken').isString().notEmpty().withMessage('Reset token required.'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters.')
  ],
  validate,
  resetPasswordWithOtp
);


// ================= PROFILE =================

router.get('/profile',  authMiddleware, getProfile);
router.get('/verify',   authMiddleware, verifyToken);
router.get('/sessions', authMiddleware, getSessions);


module.exports = router;
