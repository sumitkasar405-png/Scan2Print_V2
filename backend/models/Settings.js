const mongoose = require('mongoose');
const settingSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, unique: true, index: true },
  general: { type: mongoose.Schema.Types.Mixed, default: {} },
  printer: { type: mongoose.Schema.Types.Mixed, default: {} },
  autoDeleteMinutes: { type: Number, default: 5, min: 1, max: 10080 },
  notifications: { type: mongoose.Schema.Types.Mixed, default: {} },
  security: { type: mongoose.Schema.Types.Mixed, default: {} },
  users: { type: mongoose.Schema.Types.Mixed, default: {} },
  backup: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, collection: 'settings' });
module.exports = mongoose.models.Settings || mongoose.model('Settings', settingSchema);
