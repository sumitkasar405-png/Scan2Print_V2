const QRCode = require('qrcode');
const { randomUUID } = require('crypto');
const QRCodeRecord = require('../models/QRCode');
const PrintCenter = require('../models/PrintCenter');
const { signQrPayload, hashToken } = require('../utils/crypto');
const { publicUploadUrl } = require('../utils/publicUrl');

async function createPermanentQr(center) {
  const qrId = randomUUID();
  const issuedAt = Date.now();
  const payload = { shopId: center.shopId, centerId: String(center._id), qrId, issuedAt, expiresAt: null };
  const signedToken = signQrPayload(payload);
  // Always use the current public URL from environment variables, not the stored uploadUrl
  // This ensures QR codes work across different networks (mobile data, different WiFi, etc.)
  const centerCode = center.centerCode || center.shopId;
  const currentUploadUrl = publicUploadUrl(centerCode);
  const publicUrl = `${currentUploadUrl}?qr=${encodeURIComponent(signedToken)}`;
  const dataUrl = await QRCode.toDataURL(publicUrl, { errorCorrectionLevel: 'H', margin: 2, width: 500 });
  return QRCodeRecord.create({
    centerId: center._id, qrId, permanentKey: 'primary', tokenHash: hashToken(signedToken), issuedAt: new Date(issuedAt), dataUrl, publicUrl, expiresAt: null,
  });
}

async function attachQrToCenter(center, qr) {
  await PrintCenter.updateOne(
    { _id: center._id },
    { $set: { qrId: qr._id, qrCodeImage: qr.dataUrl } },
  );
  center.qrId = qr._id;
  center.qrCodeImage = qr.dataUrl;
  return qr;
}

async function markPermanent(qr) {
  if (qr.permanentKey === 'primary') return qr;
  try {
    await QRCodeRecord.updateOne({ _id: qr._id, permanentKey: { $ne: 'primary' } }, { $set: { permanentKey: 'primary', expiresAt: null } });
    return await QRCodeRecord.findById(qr._id) || qr;
  } catch (error) {
    if (error?.code !== 11000) throw error;
    return QRCodeRecord.findOne({ centerId: qr.centerId, permanentKey: 'primary' });
  }
}

/**
 * Return the one printed QR for a center. This operation is idempotent and
 * safe when a legacy center, two browser tabs, or a deployment migration all
 * ask for a QR at once. It intentionally never replaces an existing link.
 */
async function getOrCreatePermanentQr(center) {
  let qr = center.qrId ? await QRCodeRecord.findById(center.qrId) : null;
  if (!qr) qr = await QRCodeRecord.findOne({ centerId: center._id, permanentKey: 'primary' });
  if (!qr) qr = await QRCodeRecord.findOne({ centerId: center._id }).sort({ createdAt: 1 });

  if (qr) {
    qr = await markPermanent(qr);
    return attachQrToCenter(center, qr);
  }

  try {
    qr = await createPermanentQr(center);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    qr = await QRCodeRecord.findOne({ centerId: center._id, permanentKey: 'primary' });
    if (!qr) throw error;
  }
  return attachQrToCenter(center, qr);
}

// Kept as the registration/migration entry point. The former implementation
// regenerated and invalidated QR links; callers now always receive the same
// permanent QR instead.
async function generateQrForCenter(center) {
  return getOrCreatePermanentQr(center);
}

/**
 * generateQRCode(userId, centerCode)
 * Called by authController during registration.
 * Builds a minimal center-like object so createPermanentQr can work
 * without requiring a full PrintCenter DB record at signup time.
 * Returns { url, qrCodeImage } on success.
 */
async function generateQRCode(userId, centerCode) {
  const { publicUploadUrl } = require('../utils/publicUrl');
  const uploadUrl = publicUploadUrl(centerCode);

  const centerLike = {
    _id: userId,
    shopId: centerCode,
    uploadUrl,
  };

  const qr = await createPermanentQr(centerLike);

  return {
    url: qr.publicUrl,
    qrCodeImage: qr.dataUrl,
  };
}

// Export the low-level creator for the explicit regenerate endpoint.  Keep
// the idempotent entry point above for registration/migration callers.
module.exports = { createPermanentQr, generateQrForCenter, getOrCreatePermanentQr, generateQRCode };
