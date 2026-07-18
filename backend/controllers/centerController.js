const QRCode = require('../models/QRCode');
const { getPublicCenterByCode } = require('../services/centerService');
const { serializePublicCenter } = require('../utils/serializers');
const { verifyQrPayload, hashToken } = require('../utils/crypto');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/apiError');

const getPublicPrintCenter = asyncHandler(async (req, res) => {
  const result = await getPublicCenterByCode(req.params.centerCode);
  if (!result) throw new ApiError(404, 'Print center not found.');
  const { center } = result;
  if (center.status !== 'active') throw new ApiError(403, 'This print center is not accepting uploads.');
  const qrToken = String(req.query.qr || '').trim();
  if (!qrToken) throw new ApiError(403, 'Please scan the print center\'s QR code to upload files.');
  const payload = qrToken ? verifyQrPayload(qrToken) : null;
  if (qrToken && (!payload || payload.centerId !== String(center._id) || (payload.expiresAt && payload.expiresAt <= Date.now()))) throw new ApiError(403, 'QR code is invalid or expired.');
  const qrFilter = qrToken ? { centerId: center._id, qrId: payload.qrId, tokenHash: hashToken(qrToken) } : { _id: center.qrId };
  const qr = await QRCode.findOne({ ...qrFilter, active: true, $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }] });
  if (center.qrId && !qr) throw new ApiError(403, 'This QR code is disabled or expired.');
  // A direct public-center lookup is required by the existing upload page and
  // is not a QR scan.  Count only cryptographically verified QR visits.
  if (qr && qrToken) await QRCode.updateOne({ _id: qr._id }, { $inc: { scanCount: 1 }, $set: { lastScannedAt: new Date() } });
  res.json({ success: true, message: 'Print center fetched successfully.', center: serializePublicCenter(center) });
});

module.exports = { getPublicPrintCenter };
