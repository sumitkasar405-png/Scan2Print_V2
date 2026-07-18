const Notification = require('../models/Notification');

async function listNotifications(centerId, { unreadOnly = false, limit = 50 } = {}) {
  const filter = { centerId };
  if (unreadOnly) filter.readAt = null;
  return Notification.find(filter).sort({ createdAt: -1 }).limit(Math.min(Number(limit) || 50, 100));
}

module.exports = { listNotifications };
