const PrintRequest = require('../models/PrintRequest');
const Printer = require('../models/Printer');
const { serializeUpload } = require('../utils/serializers');
const { transitionUpload } = require('../services/printWorkflowService');
const { startPrinterJob } = require('../services/printerService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const listPending = asyncHandler(async (req, res) => {
  const requests = await PrintRequest.find({ centerId: req.center._id, status: { $in: ['pending', 'printing'] } }).sort({ priority: -1, sequenceNumber: 1 });
  res.json({ success: true, requests: requests.map(serializeUpload) });
});

const listCompleted = asyncHandler(async (req, res) => {
  const requests = await PrintRequest.find({ centerId: req.center._id, status: 'completed' }).sort({ completedAt: -1 });
  res.json({ success: true, requests: requests.map(serializeUpload) });
});

const acceptUpload = asyncHandler(async (req, res) => {
  const upload = await PrintRequest.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!upload) throw new ApiError(404, 'Print request not found.');
  const updated = await transitionUpload({ upload, status: 'pending', actorId: req.user._id });
  res.json({ success: true, request: serializeUpload(updated) });
});

const rejectUpload = asyncHandler(async (req, res) => {
  const upload = await PrintRequest.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!upload) throw new ApiError(404, 'Print request not found.');
  const updated = await transitionUpload({ upload, status: 'rejected', actorId: req.user._id, reason: String(req.body.reason || '') });
  res.json({ success: true, request: serializeUpload(updated) });
});

const printUpload = asyncHandler(async (req, res) => {
  let printerId = req.body.printerId;
  if (!printerId) {
    const printer = await Printer.findOne({ centerId: req.center._id, enabled: true }).sort({ isDefault: -1, status: 1 });
    printerId = printer?._id;
  }
  if (!printerId) throw new ApiError(409, 'No enabled printer is configured.');
  const job = await startPrinterJob({ centerId: req.center._id, uploadId: req.params.id, printerId, actorId: req.user._id });
  res.status(202).json({ success: true, message: 'Printer accepted the job for processing.', job });
});

module.exports = { listPending, listCompleted, acceptUpload, rejectUpload, printUpload };
