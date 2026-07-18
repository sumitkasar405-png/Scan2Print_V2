const mongoose = require('mongoose');
const deleteJobSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', required: true, index: true },
  uploadId: { type: mongoose.Schema.Types.ObjectId, ref: 'CustomerUpload', required: true, unique: true },
  runAt: { type: Date, required: true, index: true },
  status: { type: String, enum: ['scheduled', 'processing', 'completed', 'failed'], default: 'scheduled', index: true },
  attempts: { type: Number, default: 0 },
  error: { type: String, default: '' },
}, { timestamps: true, collection: 'deletejobs' });
module.exports = mongoose.models.DeleteJob || mongoose.model('DeleteJob', deleteJobSchema);
