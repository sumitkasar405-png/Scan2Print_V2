const PrintRequest = require('../models/PrintRequest');
const PrinterJob = require('../models/PrinterJob');
const Notification = require('../models/Notification');
const { serializeUpload } = require('../utils/serializers');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/apiError');

const search = asyncHandler(async (req, res) => {
  const query = String(req.query.q || '').trim();
  if (query.length < 2) throw new ApiError(400, 'Search query must contain at least two characters.');
  const expression = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
  const [uploads, printerJobs, notifications] = await Promise.all([
    PrintRequest.find({ centerId: req.center._id, $or: [{ requestId: expression }, { originalFileName: expression }, { customerName: expression }] }).limit(25),
    PrinterJob.find({ centerId: req.center._id, $or: [{ externalJobId: expression }, { status: expression }] }).limit(25),
    Notification.find({ centerId: req.center._id, $or: [{ title: expression }, { message: expression }] }).limit(25),
  ]);
  res.json({ success: true, uploads: uploads.map(serializeUpload), printerJobs, notifications });
});

module.exports = { search };
