const QRCode = require('../models/QRCode');
const { getOrCreatePermanentQr } = require('../services/qrService');
const { recordAudit } = require('../services/auditService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const serializeQr = (record) => ({ id: String(record._id), qrId: record.qrId, image: record.dataUrl, url: record.publicUrl, active: record.active, expiresAt: record.expiresAt, scanCount: record.scanCount, lastScannedAt: record.lastScannedAt, createdAt: record.createdAt });

const getCurrentQr = asyncHandler(async (req, res) => {
  const records = await QRCode.find({ centerId: req.center._id }).sort({ createdAt: -1 }).limit(20);
  res.json({ success: true, qr: records.find((record) => String(record._id) === String(req.center.qrId)) ? serializeQr(records.find((record) => String(record._id) === String(req.center.qrId))) : null, history: records.map(serializeQr) });
});

const regenerateQr = asyncHandler(async (req, res) => {
  try {
    if (!req.center || !req.center._id) {
      throw new ApiError(400, 'Invalid center data');
    }
    if (!req.center.shopId) {
      throw new ApiError(400, 'Center missing shopId');
    }

    // The printed QR is permanent. Reuse the existing record so this endpoint
    // remains safe to call repeatedly and cannot violate the unique primary key.
    const qr = await getOrCreatePermanentQr(req.center);
    await recordAudit(req, { centerId: req.center._id, action: 'qr.confirmed', entityType: 'QRCode', entityId: qr._id });

    res.json({ success: true, message: 'Permanent QR code confirmed.', qr: serializeQr(qr) });
  } catch (error) {
    throw error;
  }
});

const updateQr = asyncHandler(async (req, res) => {
  const qr = await QRCode.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!qr) throw new ApiError(404, 'QR code not found.');
  if (typeof req.body.active === 'boolean') qr.active = req.body.active;
  if (Object.prototype.hasOwnProperty.call(req.body, 'expiresAt')) throw new ApiError(409, 'The permanent QR code cannot be given an expiration date.');
  await qr.save();
  res.json({ success: true, qr: serializeQr(qr) });
});

const downloadQr = asyncHandler(async (req, res) => {
  const qr = await QRCode.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!qr) throw new ApiError(404, 'QR code not found.');
  const match = qr.dataUrl.match(/^data:image\/png;base64,(.+)$/);
  if (!match) throw new ApiError(500, 'QR image is unavailable.');
  res.type('png').setHeader('Content-Disposition', `attachment; filename="scan2print-${qr.qrId}.png"`).send(Buffer.from(match[1], 'base64'));
});

module.exports = { getCurrentQr, regenerateQr, updateQr, downloadQr };
