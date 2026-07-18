const ActivityLog = require('../models/ActivityLog');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const { emitToCenter } = require('./socketService');

async function recordActivity({ centerId, actorId = null, type, message, metadata = {} }) {
  return ActivityLog.create({ centerId, actorId, type, message, metadata });
}

async function recordAudit(req, { centerId = null, action, entityType, entityId = '', before = null, after = null }) {
  return AuditLog.create({
    centerId, actorId: req.user?._id || null, action, entityType, entityId: String(entityId), before, after,
    ipAddress: req.ip || '', userAgent: req.get?.('user-agent') || '',
  });
}

async function notifyCenter({ centerId, userId = null, type, title, message, metadata = {} }) {
  const notification = await Notification.create({ centerId, userId, type, title, message, metadata });
  emitToCenter(centerId, 'notification:new', notification.toObject());
  return notification;
}

module.exports = { recordActivity, recordAudit, notifyCenter };
