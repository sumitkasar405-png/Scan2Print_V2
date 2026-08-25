const bcrypt = require('bcryptjs');
const Printer = require('../models/Printer');
const PrintCenter = require('../models/PrintCenter');
const { randomToken } = require('../utils/crypto');
const {
  autoDetectForCenter,
  heartbeatPrinter,
  reconcilePrinterJobs,
  startPrinterJob,
  completePrinterJob,
  updatePrinterJobProgress,
  setPrinterPaused,
  cancelPrinterJob,
  restartPrinter,
  testPrinter,
} = require('../services/printerService');
const { recordActivity, recordAudit } = require('../services/auditService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const centerScope = (req) => req.center._id;

const listPrinters = asyncHandler(async (req, res) => {
  const printers = await Printer.find({ centerId: centerScope(req) }).sort({ isDefault: -1, name: 1 });
  res.json({ success: true, printers });
});

const autoDetect = asyncHandler(async (req, res) => {
  const printers = await autoDetectForCenter(centerScope(req));
  res.json({ success: true, printers, message: printers.length ? `${printers.length} printer(s) detected.` : 'No installed printers were found.' });
});

// Self-service Print Agent onboarding: generate this shop's own MQTT
// credentials with a single click (see backend/mosquitto/README.md). The
// plaintext password is only ever returned here, never stored or shown again.
const generateAgentCredentials = asyncHandler(async (req, res) => {
  const centerId = centerScope(req);
  const mqttUsername = `center_${centerId}`;
  const mqttPassword = randomToken(24);
  const mqttApiKeyHash = await bcrypt.hash(mqttPassword, Number(process.env.BCRYPT_ROUNDS || 12));
  const center = await PrintCenter.findByIdAndUpdate(
    centerId,
    { $set: { mqttUsername, mqttApiKeyHash, mqttCredentialIssuedAt: new Date() } },
    { new: true },
  );
  if (!center) throw new ApiError(404, 'Print center not found.');
  await recordAudit(req, { centerId, action: 'printer.agent_credentials_generated', entityType: 'PrintCenter', entityId: centerId });
  res.json({
    success: true,
    credentials: {
      centerId: String(centerId),
      mqttUsername,
      mqttPassword,
      mqttUrl: process.env.MQTT_PUBLIC_URL || process.env.MQTT_URL || '',
      apiBaseUrl: process.env.PUBLIC_API_BASE_URL || process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || '',
    },
  });
});

const createPrinter = asyncHandler(async (req, res) => {
  const { name, type, connection, ipAddress, ippUrl, driver, paper, systemName } = req.body || {};
  if (!String(name || '').trim()) throw new ApiError(400, 'A printer name is required.');
  const printer = await Printer.create({
    centerId: centerScope(req),
    name: String(name).trim(),
    systemName: systemName || '',
    type: type || 'usb',
    connection: connection || 'system',
    ipAddress: ipAddress || '',
    ippUrl: ippUrl || '',
    driver: driver || '',
    paper: paper || 'A4',
  });
  await recordAudit(req, { centerId: centerScope(req), action: 'printer.created', entityType: 'Printer', entityId: printer._id, after: { name: printer.name } });
  res.status(201).json({ success: true, printer });
});

// Used both for POST /printers/heartbeat (refresh every printer for this
// center) and POST /printers/:id/heartbeat (refresh a single printer).
const heartbeat = asyncHandler(async (req, res) => {
  const centerId = centerScope(req);
  if (req.params.id) {
    const printer = await Printer.findOne({ _id: req.params.id, centerId });
    if (!printer) throw new ApiError(404, 'Printer not found.');
    const updated = await heartbeatPrinter(printer);
    await reconcilePrinterJobs(updated);
    return res.json({ success: true, printer: updated });
  }
  const printers = await Printer.find({ centerId });
  const refreshed = [];
  for (const printer of printers) {
    if (printer.connection === 'agent') { refreshed.push(printer); continue; }
    try {
      const updated = await heartbeatPrinter(printer);
      await reconcilePrinterJobs(updated);
      refreshed.push(updated);
    } catch (error) {
      console.error(`Unable to refresh printer ${printer._id}:`, error.message);
      refreshed.push(printer);
    }
  }
  res.json({ success: true, printers: refreshed });
});

const updateJob = asyncHandler(async (req, res) => {
  const { status, progress = 50, error = '' } = req.body || {};
  if (!status) throw new ApiError(400, 'A job status is required.');
  const job = ['completed', 'failed', 'cancelled'].includes(status)
    ? await completePrinterJob({ centerId: centerScope(req), jobId: req.params.jobId, actorId: req.user._id, status, error })
    : await updatePrinterJobProgress({ centerId: centerScope(req), jobId: req.params.jobId, progress, status });
  res.json({ success: true, job });
});

const cancelJobHandler = asyncHandler(async (req, res) => {
  const job = await cancelPrinterJob({ centerId: centerScope(req), jobId: req.params.jobId, actorId: req.user._id });
  res.json({ success: true, job });
});

const submitJob = asyncHandler(async (req, res) => {
  const { uploadId } = req.body || {};
  if (!uploadId) throw new ApiError(400, 'An uploadId is required.');
  const job = await startPrinterJob({ centerId: centerScope(req), uploadId, printerId: req.params.id, actorId: req.user._id });
  res.status(201).json({ success: true, job, message: 'Print request sent to the printer.' });
});

const pausePrinter = asyncHandler(async (req, res) => {
  const printer = await setPrinterPaused({ centerId: centerScope(req), printerId: req.params.id, paused: true, actorId: req.user._id });
  res.json({ success: true, printer });
});

const resumePrinter = asyncHandler(async (req, res) => {
  const printer = await setPrinterPaused({ centerId: centerScope(req), printerId: req.params.id, paused: false, actorId: req.user._id });
  res.json({ success: true, printer });
});

const restartPrinterHandler = asyncHandler(async (req, res) => {
  const printer = await restartPrinter({ centerId: centerScope(req), printerId: req.params.id, actorId: req.user._id });
  res.json({ success: true, printer });
});

const reconnectPrinter = asyncHandler(async (req, res) => {
  const printer = await Printer.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  const updated = await heartbeatPrinter(printer);
  await reconcilePrinterJobs(updated);
  await recordActivity({ centerId: centerScope(req), actorId: req.user._id, type: 'printer.reconnected', message: `${updated.name} reconnect was attempted.` });
  res.json({ success: true, printer: updated });
});

const testPrint = asyncHandler(async (req, res) => {
  await testPrinter({ centerId: centerScope(req), printerId: req.params.id, actorId: req.user._id });
  res.json({ success: true, message: 'Test page submitted to the printer.' });
});

const updatePrinter = asyncHandler(async (req, res) => {
  const printer = await Printer.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  const { name, paper, driver, ipAddress, ippUrl, enabled, isDefault } = req.body || {};
  if (name !== undefined) printer.name = String(name).trim();
  if (paper !== undefined) printer.paper = paper;
  if (driver !== undefined) printer.driver = driver;
  if (ipAddress !== undefined) printer.ipAddress = ipAddress;
  if (ippUrl !== undefined) printer.ippUrl = ippUrl;
  if (enabled !== undefined) printer.enabled = Boolean(enabled);
  if (isDefault) await Printer.updateMany({ centerId: centerScope(req), _id: { $ne: printer._id } }, { $set: { isDefault: false } });
  if (isDefault !== undefined) printer.isDefault = Boolean(isDefault);
  await printer.save();
  await recordAudit(req, { centerId: centerScope(req), action: 'printer.updated', entityType: 'Printer', entityId: printer._id, after: req.body });
  res.json({ success: true, printer });
});

module.exports = {
  listPrinters,
  autoDetect,
  generateAgentCredentials,
  createPrinter,
  heartbeat,
  updateJob,
  cancelJob: cancelJobHandler,
  submitJob,
  pausePrinter,
  resumePrinter,
  restartPrinter: restartPrinterHandler,
  reconnectPrinter,
  testPrint,
  updatePrinter,
};