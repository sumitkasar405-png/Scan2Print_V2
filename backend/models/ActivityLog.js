const mongoose = require('mongoose');
const activityLogSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', default: null, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  type: { type: String, required: true, index: true },
  message: { type: String, required: true },
  metadata: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, collection: 'activitylogs' });
activityLogSchema.index({ centerId: 1, createdAt: -1 });
module.exports = mongoose.models.ActivityLog || mongoose.model('ActivityLog', activityLogSchema);
