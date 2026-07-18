const mongoose = require('mongoose');
const auditLogSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', default: null, index: true },
  actorId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', default: null },
  action: { type: String, required: true, index: true },
  entityType: { type: String, required: true },
  entityId: { type: String, default: '' },
  before: { type: mongoose.Schema.Types.Mixed, default: null },
  after: { type: mongoose.Schema.Types.Mixed, default: null },
  ipAddress: { type: String, default: '' },
  userAgent: { type: String, default: '' },
}, { timestamps: true, collection: 'auditlogs' });
auditLogSchema.index({ centerId: 1, createdAt: -1 });
module.exports = mongoose.models.AuditLog || mongoose.model('AuditLog', auditLogSchema);
