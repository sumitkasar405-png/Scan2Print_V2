const QRCode = require('../models/QRCode');
const { getOrCreatePermanentQr, createPermanentQr, attachQrToCenter } = require('../services/qrService');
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
    // Actually regenerate the QR code with the current public URL
    // This ensures QR codes work across different networks (mobile data, different WiFi, etc.)
    console.log('[QR Regenerate] Starting QR regeneration for center:', req.center._id, req.center.centerCode);
    
    if (!req.center || !req.center._id) {
      throw new ApiError(400, 'Invalid center data');
    }
    if (!req.center.shopId) {
      throw new ApiError(400, 'Center missing shopId');
    }
    
    console.log('[QR Regenerate] Creating new QR for center:', req.center._id);
    const newQr = await createPermanentQr(req.center);
    console.log('[QR Regenerate] QR created:', newQr.qrId);
    
    console.log('[QR Regenerate] Attaching QR to center:', req.center._id);
    await attachQrToCenter(req.center, newQr);
    console.log('[QR Regenerate] QR attached to center');
    
    console.log('[QR Regenerate] Recording audit log');
    await recordAudit(req, { centerId: req.center._id, action: 'qr.regenerated', entityType: 'QRCode', entityId: newQr._id });
    console.log('[QR Regenerate] Audit recorded');
    
    res.json({ success: true, message: 'QR code regenerated with current public URL.', qr: serializeQr(newQr) });
  } catch (error) {
    console.error('[QR Regenerate] Error:', error.message, error.stack);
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
