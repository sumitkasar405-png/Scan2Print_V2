const mongoose = require('mongoose');
const reportSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  period: { type: String, enum: ['daily', 'weekly', 'monthly', 'yearly'], required: true },
  periodStart: { type: Date, required: true },
  totals: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, collection: 'reports' });
reportSchema.index({ centerId: 1, period: 1, periodStart: 1 }, { unique: true });
module.exports = mongoose.models.Report || mongoose.model('Report', reportSchema);
