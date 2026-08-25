const mongoose = require('mongoose');
const printerJobSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerUpload', required: true, index: true },
  printerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Printer', required: true, index: true },
  requestedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  externalJobId: { type: String, default: '' },
  systemJobId: { type: String, default: '', index: true },
  // Windows spooler jobs are discovered after submission.  Once a job has
  // been observed, its disappearance from the local spooler is a reliable
  // terminal completion signal.
  spoolerSeen: { type: Boolean, default: false },
  status: { type: String, enum: ['queued', 'printing', 'completed', 'failed', 'cancelled', 'paused'], default: 'queued', index: true },
  progress: { type: Number, min: 0, max: 100, default: 0 },
  error: { type: String, default: '' },
  options: { type: mongoose.Schema.Types.Mixed, default: {} },
  startedAt: { type: Date, default: null },
  completedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'printerjobs' });
printerJobSchema.index({ centerId: 1, status: 1, createdAt: -1 });
module.exports = mongoose.models.PrinterJob || mongoose.model('PrinterJob', printerJobSchema);
