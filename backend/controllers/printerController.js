const Printer = require('../models/Printer');
const PrinterJob = require('../models/PrinterJob');
const {
  autoDetectForCenter,
  heartbeatPrinter,
  startPrinterJob,
  completePrinterJob,
  updatePrinterJobProgress,
  setPrinterPaused,
  cancelPrinterJob,
  restartPrinter,
  testPrinter,
} = require('../services/printerService');
const { emitToCenter } = require('../services/socketService');
const { recordAudit } = require('../services/auditService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const listPrinters = asyncHandler(async (req, res) => {
  const printers = await Printer.find({ centerId: req.center._id }).sort({ isDefault: -1, name: 1 });
  res.json({ success: true, printers });
});

const autoDetect = asyncHandler(async (req, res) => {
  const printers = await autoDetectForCenter(req.center._id);
  printers.forEach((printer) => emitToCenter(req.center._id, 'printer:status', printer.toObject()));
  res.json({ success: true, printers, message: `${printers.length} system printer(s) detected.` });
});

const createPrinter = asyncHandler(async (req, res) => {
  const name = String(req.body.name || '').trim();
  if (!name) throw new ApiError(400, 'Printer name is required.');
  if (req.body.isDefault) await Printer.updateMany({ centerId: req.center._id }, { $set: { isDefault: false } });
  const printer = await Printer.create({
    centerId: req.center._id, name, systemName: String(req.body.systemName || name), type: req.body.type || 'usb', connection: req.body.connection || 'system',
    ipAddress: String(req.body.ipAddress || ''), ippUrl: String(req.body.ippUrl || ''), driver: String(req.body.driver || ''), paper: req.body.paper || 'A4', isDefault: Boolean(req.body.isDefault), status: 'unknown',
  });
  await recordAudit(req, { centerId: req.center._id, action: 'printer.created', entityType: 'Printer', entityId: printer._id, after: printer.toObject() });
  res.status(201).json({ success: true, printer: await heartbeatPrinter(printer) });
});

const updatePrinter = asyncHandler(async (req, res) => {
  const printer = await Printer.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  const editable = ['name', 'systemName', 'type', 'connection', 'ipAddress', 'ippUrl', 'driver', 'paper', 'paperRemaining', 'tonerLevel', 'enabled', 'isDefault'];
  editable.forEach((field) => { if (Object.prototype.hasOwnProperty.call(req.body, field)) printer[field] = req.body[field]; });
  if (printer.isDefault) await Printer.updateMany({ centerId: req.center._id, _id: { $ne: printer._id } }, { $set: { isDefault: false } });
  await printer.save();
  emitToCenter(req.center._id, 'printer:status', printer.toObject());
  res.json({ success: true, printer });
});

const heartbeat = asyncHandler(async (req, res) => {
  if (req.params.id) {
    const printer = await Printer.findOne({ _id: req.params.id, centerId: req.center._id });
    if (!printer) throw new ApiError(404, 'Printer not found.');
    return res.json({ success: true, printer: await heartbeatPrinter(printer) });
  }
  const printers = await Printer.find({ centerId: req.center._id });
  const updated = await Promise.all(printers.map(heartbeatPrinter));
  res.json({ success: true, printers: updated });
});

const submitJob = asyncHandler(async (req, res) => {
  const job = await startPrinterJob({ centerId: req.center._id, uploadId: req.body.uploadId, printerId: req.params.id, actorId: req.user._id });
  res.status(202).json({ success: true, job });
});

const updateJob = asyncHandler(async (req, res) => {
  const status = String(req.body.status || '');
  let job;
  if (['completed', 'failed', 'cancelled'].includes(status)) {
    job = await completePrinterJob({ centerId: req.center._id, jobId: req.params.jobId, actorId: req.user._id, status, error: String(req.body.error || '') });
  } else {
    job = await updatePrinterJobProgress({
      centerId: req.center._id,
      jobId: req.params.jobId,
      progress: req.body.progress,
      status: status || 'printing',
    });
  }
  res.json({ success: true, job });
});

const pausePrinter = asyncHandler(async (req, res) => {
  const printer = await setPrinterPaused({ centerId: req.center._id, printerId: req.params.id, paused: true, actorId: req.user._id });
  res.json({ success: true, message: 'Printer paused.', printer });
});

const resumePrinter = asyncHandler(async (req, res) => {
  const printer = await setPrinterPaused({ centerId: req.center._id, printerId: req.params.id, paused: false, actorId: req.user._id });
  res.json({ success: true, message: 'Printer resumed.', printer });
});

const restartPrinterController = asyncHandler(async (req, res) => {
  const printer = await restartPrinter({ centerId: req.center._id, printerId: req.params.id, actorId: req.user._id });
  res.json({ success: true, message: 'Printer restarted.', printer });
});

const reconnectPrinter = asyncHandler(async (req, res) => {
  const printer = await Printer.findOne({ _id: req.params.id, centerId: req.center._id });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  const updated = await heartbeatPrinter(printer);
  res.json({ success: true, message: 'Printer connection checked.', printer: updated });
});

const testPrint = asyncHandler(async (req, res) => {
  const result = await testPrinter({ centerId: req.center._id, printerId: req.params.id, actorId: req.user._id });
  res.status(202).json({ success: true, message: 'Test page submitted to the printer.', result });
});

const cancelJob = asyncHandler(async (req, res) => {
  const job = await cancelPrinterJob({ centerId: req.center._id, jobId: req.params.jobId, actorId: req.user._id });
  res.json({ success: true, message: 'Printer job cancelled.', job });
});

module.exports = {
  listPrinters,
  autoDetect,
  createPrinter,
  updatePrinter,
  heartbeat,
  submitJob,
  updateJob,
  pausePrinter,
  resumePrinter,
  restartPrinter: restartPrinterController,
  reconnectPrinter,
  testPrint,
  cancelJob,
};
