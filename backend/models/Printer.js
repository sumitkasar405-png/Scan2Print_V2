const mongoose = require('mongoose');
const printerSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  name: { type: String, required: true, trim: true },
  systemName: { type: String, default: '' },
  type: { type: String, enum: ['usb', 'wifi', 'lan', 'ipp', 'thermal', 'laser', 'inkjet'], default: 'usb' },
  connection: { type: String, enum: ['usb', 'network', 'ipp', 'system', 'agent'], default: 'system' },
  ipAddress: { type: String, default: '' },
  ippUrl: { type: String, default: '' },
  driver: { type: String, default: '' },
  paper: { type: String, default: 'A4' },
  paperRemaining: { type: Number, min: 0, max: 100, default: null },
  tonerLevel: { type: Number, min: 0, max: 100, default: null },
  status: { type: String, enum: ['ready', 'printing', 'paused', 'offline', 'error', 'unknown'], default: 'unknown', index: true },
  error: { type: String, default: '' },
  queueDepth: { type: Number, default: 0 },
  lastHeartbeatAt: { type: Date, default: null },
  isDefault: { type: Boolean, default: false },
  enabled: { type: Boolean, default: true },
}, { timestamps: true, collection: 'printers' });
printerSchema.index({ centerId: 1, name: 1 }, { unique: true });
module.exports = mongoose.models.Printer || mongoose.model('Printer', printerSchema);
