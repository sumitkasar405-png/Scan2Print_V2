// ============================================================
// otpService.js
// Sends OTP to a registered Indian mobile number via Fast2SMS.
// Fast2SMS offers a free tier — no registration fee needed.
// Docs: https://www.fast2sms.com/docs/
// ============================================================

const crypto = require('crypto');

// In-memory OTP store (works for single-process server).
// For multi-process / production → store in Redis or MongoDB.
// Structure: { [mobile]: { otp, expiresAt, attempts } }
const otpStore = new Map();

const OTP_EXPIRY_MS  = 10 * 60 * 1000; // 10 minutes
const MAX_ATTEMPTS   = 5;
const OTP_LENGTH     = 6;


// ================= GENERATE OTP =================

function generateOtp() {
  // Cryptographically random 6-digit number
  const bytes = crypto.randomBytes(4);
  const num   = bytes.readUInt32BE(0);
  return String(num % 1000000).padStart(OTP_LENGTH, '0');
}


// ================= SEND OTP =================

async function sendOtp(mobile) {
  const otp = generateOtp();

  otpStore.set(mobile, {
    otp,
    expiresAt: Date.now() + OTP_EXPIRY_MS,
    attempts: 0
  });

  const sent = await deliverOtp(mobile, otp);

  // Always log in development so you can test without real SMS
  if (process.env.NODE_ENV !== 'production') {
    console.log(`[OTP] Mobile: ${mobile}  OTP: ${otp}  (sent via SMS: ${sent})`);
  }

  return { success: true, sent };
}


// ================= DELIVER VIA FAST2SMS =================
// Uses the Fast2SMS DLT route (free tier).
// Set FAST2SMS_API_KEY in your .env file.
// Get free key at: https://www.fast2sms.com/

async function deliverOtp(mobile, otp) {
  const apiKey = process.env.FAST2SMS_API_KEY;

  if (!apiKey) {
    // No API key → development mode, OTP is logged to console only
    console.warn('[OTP] FAST2SMS_API_KEY not set. OTP logged to console only.');
    return false;
  }

  try {
    const response = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        'authorization': apiKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        route: 'otp',
        variables_values: otp,
        numbers: mobile.replace(/^\+91/, '').replace(/\D/g, '')
      })
    });

    const data = await response.json();

    if (data.return === true) {
      return true;
    } else {
      console.error('[OTP] Fast2SMS error:', data.message);
      return false;
    }
  } catch (err) {
    console.error('[OTP] Fast2SMS request failed:', err.message);
    return false;
  }
}


// ================= VERIFY OTP =================

function verifyOtp(mobile, inputOtp) {
  const record = otpStore.get(mobile);

  if (!record) {
    return { valid: false, reason: 'No OTP found for this mobile number. Please request again.' };
  }

  if (Date.now() > record.expiresAt) {
    otpStore.delete(mobile);
    return { valid: false, reason: 'OTP has expired. Please request a new one.' };
  }

  record.attempts += 1;

  if (record.attempts > MAX_ATTEMPTS) {
    otpStore.delete(mobile);
    return { valid: false, reason: 'Too many incorrect attempts. Please request a new OTP.' };
  }

  if (record.otp !== String(inputOtp).trim()) {
    return { valid: false, reason: `Incorrect OTP. ${MAX_ATTEMPTS - record.attempts} attempts remaining.` };
  }

  // OTP is correct — remove from store (single-use)
  otpStore.delete(mobile);
  return { valid: true };
}


// ================= CLEAR OTP (on password reset success) =================

function clearOtp(mobile) {
  otpStore.delete(mobile);
}


module.exports = { sendOtp, verifyOtp, clearOtp };
