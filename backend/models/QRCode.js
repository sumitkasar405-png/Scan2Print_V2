const mongoose = require('mongoose');
const qrCodeSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  qrId: { type: String, required: true, unique: true, index: true },
  // Exactly one record per center is marked as the permanent printed QR. The
  // partial unique index below also makes concurrent "create QR" requests
  // converge on one record instead of issuing competing public links.
  permanentKey: { type: String, default: null },
  tokenHash: { type: String, required: true, select: false },
  signatureVersion: { type: Number, default: 1 },
  issuedAt: { type: Date, required: true, default: Date.now, index: true },
  dataUrl: { type: String, required: true },
  publicUrl: { type: String, required: true },
  active: { type: Boolean, default: true, index: true },
  expiresAt: { type: Date, default: null, index: true },
  regeneratedAt: { type: Date, default: null },
  scanCount: { type: Number, default: 0 },
  lastScannedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'qrcode' });
qrCodeSchema.index(
  { centerId: 1, permanentKey: 1 },
  { unique: true, partialFilterExpression: { permanentKey: 'primary' } },
);
module.exports = mongoose.models.QRCode || mongoose.model('QRCode', qrCodeSchema);
