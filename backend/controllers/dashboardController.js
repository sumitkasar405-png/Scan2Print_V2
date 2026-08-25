const PrintRequest = require('../models/PrintRequest');
const ActivityLog = require('../models/ActivityLog');
const Printer = require('../models/Printer');
const { dashboardSummary } = require('../services/reportService');
const { serializeUpload } = require('../utils/serializers');
const asyncHandler = require('../utils/asyncHandler');

const getDashboard = asyncHandler(async (req, res) => {
  const [summary, recentRequests, printers, recentActivity] = await Promise.all([
    dashboardSummary(req.center._id),
    PrintRequest.find({ centerId: req.center._id }).sort({ sequenceNumber: -1 }).limit(5),
    Printer.find({ centerId: req.center._id }).sort({ isDefault: -1, name: 1 }),
    ActivityLog.find({ centerId: req.center._id }).sort({ createdAt: -1 }).limit(20),
  ]);
  res.json({ success: true, summary, recentRequests: recentRequests.map(serializeUpload), printers, recentActivity });
});

module.exports = { getDashboard };