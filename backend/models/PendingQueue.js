const mongoose = require('mongoose');
const pendingQueueSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerUpload', required: true, unique: true },
  sequenceNumber: { type: Number, required: true, index: true },
  priority: { type: String, enum: ['normal', 'high', 'urgent'], default: 'normal' },
  acceptedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  acceptedAt: { type: Date, required: true },
}, { timestamps: true, collection: 'pendingqueue' });
pendingQueueSchema.index({ centerId: 1, priority: -1, sequenceNumber: 1 });
module.exports = mongoose.models.PendingQueue || mongoose.model('PendingQueue', pendingQueueSchema);
