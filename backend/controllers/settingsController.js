const Settings = require('../models/Settings');
const PrintRequest = require('../models/PrintRequest');
const DeleteJob = require('../models/DeleteJob');
const { emitToCenter } = require('../services/socketService');
const { recordAudit } = require('../services/auditService');
const { scheduleDeleteJob } = require('../services/cleanupService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

async function findOrCreate(centerId) {
  return Settings.findOneAndUpdate({ centerId }, { $setOnInsert: { centerId, autoDeleteMinutes: 5 } }, { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true });
}

const editableFields = ['general', 'printer', 'notifications', 'security', 'users', 'backup', 'autoDeleteMinutes'];

function applySettings(settings, source) {
  editableFields.forEach((field) => {
    if (Object.prototype.hasOwnProperty.call(source, field)) settings[field] = source[field];
  });
  const retention = Number(settings.autoDeleteMinutes);
  if (!Number.isInteger(retention) || retention < 0 || retention > 10080) {
    throw new ApiError(400, 'Auto-delete duration must be between 0 (immediately) and 7 days.');
  }
  settings.autoDeleteMinutes = retention;
}

async function rescheduleRetention(centerId, minutes) {
  const uploads = await PrintRequest.find({ centerId, status: 'completed', completedAt: { $ne: null } }).select('_id completedAt deleteAt');
  await Promise.all(uploads.map(async (upload) => {
    const runAt = new Date(upload.completedAt.getTime() + minutes * 60 * 1000);
    upload.deleteAt = runAt;
    const deleteJob = await DeleteJob.findOneAndUpdate(
      { uploadId: upload._id },
      { $set: { centerId, runAt, status: 'scheduled', error: '' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    await upload.save();
    scheduleDeleteJob(deleteJob);
  }));
}

const getSettings = asyncHandler(async (req, res) => {
  res.json({ success: true, settings: await findOrCreate(req.center._id) });
});

const updateSettings = asyncHandler(async (req, res) => {
  const settings = await findOrCreate(req.center._id);
  applySettings(settings, req.body);
  await settings.save();
  await rescheduleRetention(req.center._id, settings.autoDeleteMinutes);
  await recordAudit(req, { centerId: req.center._id, action: 'settings.updated', entityType: 'Settings', entityId: settings._id, after: settings.toObject() });
  emitToCenter(req.center._id, 'settings:updated', settings.toObject());
  res.json({ success: true, settings });
});

const backupSettings = asyncHandler(async (req, res) => {
  const settings = await findOrCreate(req.center._id);
  res.type('application/json').setHeader('Content-Disposition', 'attachment; filename="scan2print-settings-backup.json"').send(JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), settings: settings.toObject() }, null, 2));
});

const restoreSettings = asyncHandler(async (req, res) => {
  const source = req.body.settings || req.body;
  const settings = await findOrCreate(req.center._id);
  applySettings(settings, source);
  await settings.save();
  await rescheduleRetention(req.center._id, settings.autoDeleteMinutes);
  await recordAudit(req, { centerId: req.center._id, action: 'settings.restored', entityType: 'Settings', entityId: settings._id, after: settings.toObject() });
  emitToCenter(req.center._id, 'settings:updated', settings.toObject());
  res.json({ success: true, settings });
});

module.exports = { getSettings, updateSettings, backupSettings, restoreSettings };