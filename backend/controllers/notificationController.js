const Notification = require('../models/Notification');
const { listNotifications } = require('../services/notificationService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const getNotifications = asyncHandler(async (req, res) => {
  const notifications = await listNotifications(req.center._id, { unreadOnly: req.query.unread === 'true', limit: req.query.limit });
  const unread = await Notification.countDocuments({ centerId: req.center._id, readAt: null });
  res.json({ success: true, unread, notifications });
});

const markRead = asyncHandler(async (req, res) => {
  const notification = await Notification.findOneAndUpdate({ _id: req.params.id, centerId: req.center._id }, { $set: { readAt: new Date() } }, { returnDocument: 'after' });
  if (!notification) throw new ApiError(404, 'Notification not found.');
  res.json({ success: true, notification });
});

const markAllRead = asyncHandler(async (req, res) => {
  await Notification.updateMany({ centerId: req.center._id, readAt: null }, { $set: { readAt: new Date() } });
  res.json({ success: true });
});

module.exports = { getNotifications, markRead, markAllRead };
