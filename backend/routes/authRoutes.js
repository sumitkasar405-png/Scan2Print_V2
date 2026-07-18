const express = require('express');
const { body } = require('express-validator');

const router = express.Router();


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
  getSessions
} = require('../controllers/authController');


// ================= AUTH MIDDLEWARE =================

const authMiddleware =
  require('../middleware/authMiddleware');
const validate = require('../middleware/validateMiddleware');
const { startSocialLogin, finishSocialLogin } = require('../controllers/socialAuthController');


// ================= REGISTER ROUTE =================

router.post(
  '/register',
  [
    body('fullName').trim().isLength({ min: 2 }).withMessage('Full name is required.'),
    body('username').trim().isLength({ min: 3, max: 50 }).withMessage('Username must be 3-50 characters.'),
    body('mobile').trim().isLength({ min: 7, max: 20 }).withMessage('A valid phone number is required.'),
    body('email').trim().isEmail().normalizeEmail().withMessage('A valid email is required.'),
    body('printCenterName').trim().isLength({ min: 2 }).withMessage('Print center name is required.'),
    body('address').trim().isLength({ min: 3 }).withMessage('Address is required.'),
    body('password').isLength({ min: 8 }).withMessage('Password must be at least 8 characters.'),
  ],
  validate,
  registerUser
);

// Social OAuth. These routes intentionally live before authenticated routes
// because the provider redirects to the callback without a Scan2Print token.
router.get('/oauth/:provider', startSocialLogin);
router.get('/oauth/:provider/callback', finishSocialLogin);
router.post('/oauth/:provider/callback', finishSocialLogin);


// ================= LOGIN ROUTE =================

router.post(
  '/login',
  [body('email').trim().isEmail().normalizeEmail(), body('password').isString().notEmpty()],
  validate,
  loginUser
);

router.post('/refresh', refreshAccessToken);
router.post('/logout', authMiddleware, logoutUser);
router.post('/forgot-password', [body('email').trim().isEmail().normalizeEmail()], validate, forgotPassword);
router.post('/reset-password', [body('token').isString().notEmpty(), body('password').isLength({ min: 8 })], validate, resetPassword);


// ================= PROFILE ROUTE =================

router.get(
  '/profile',
  authMiddleware,
  getProfile
);

router.get('/verify', authMiddleware, verifyToken);
router.get('/sessions', authMiddleware, getSessions);


// ================= EXPORT ROUTER =================

module.exports = router;
