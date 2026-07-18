const mongoose = require('mongoose');
const completedQueueSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerUpload', required: true, unique: true },
  printerJobId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrinterJob', default: null },
  printedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  printerName: { type: String, default: '' },
  pages: { type: Number, default: null },
  copies: { type: Number, required: true },
  printDurationSeconds: { type: Number, default: 0 },
  printedAt: { type: Date, required: true },
  deleteAt: { type: Date, required: true, index: true },
}, { timestamps: true, collection: 'completedqueue' });
completedQueueSchema.index({ centerId: 1, printedAt: -1 });
module.exports = mongoose.models.CompletedQueue || mongoose.model('CompletedQueue', completedQueueSchema);
