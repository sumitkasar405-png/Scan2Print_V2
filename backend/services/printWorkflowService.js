const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const DeleteJob = require('../models/DeleteJob');
const Settings = require('../models/Settings');
const { serializeUpload } = require('../utils/serializers');
const { emitToCenter } = require('./socketService');
const { emitRefreshEvents } = require('./realtimeService');
const { recordActivity, notifyCenter } = require('./auditService');
const { snapshotReports } = require('./reportService');
const { scheduleDeleteJob } = require('./cleanupService');
const ApiError = require('../utils/apiError');

const transitions = {
  new: new Set(['pending', 'rejected', 'deleted']),
  pending: new Set(['printing', 'completed', 'rejected', 'deleted']),
  printing: new Set(['pending', 'completed', 'failed']),
  failed: new Set(['pending', 'deleted']),
  completed: new Set(['deleted']),
  rejected: new Set(['deleted']),
  deleted: new Set(),
};

async function publishUploadTransition({ upload, previousStatus, status, actorId, reason = '' }) {
  const serialized = serializeUpload(upload);
  await recordActivity({
    centerId: upload.centerId, actorId, type: `upload.${status}`,
    message: `Print request ${upload.requestId} moved from ${previousStatus} to ${status}.`, metadata: { uploadId: String(upload._id), requestId: upload.requestId, ...(reason ? { reason } : {}) },
  });
  await notifyCenter({
    centerId: upload.centerId, type: status === 'completed' ? 'queue' : 'upload', title: 'Print request updated',
    message: `${upload.requestId} is now ${status}.`, metadata: { uploadId: String(upload._id), status },
  });
  emitToCenter(upload.centerId, 'queue:updated', { upload: serialized, previousStatus, status });
  emitToCenter(upload.centerId, status === 'completed' ? 'upload:completed' : 'upload:updated', serialized);
  emitToCenter(upload.centerId, 'statusChanged', { upload: serialized, previousStatus, status });
  if (status === 'printing') emitToCenter(upload.centerId, 'printStarted', serialized);
  emitRefreshEvents(upload.centerId, `upload.${status}`, { uploadId: String(upload._id), status, previousStatus });
  return serialized;
}

async function autoDeleteAt(centerId, completedAt) {
  const settings = await Settings.findOne({ centerId }).lean();
  // BUG FIX: `settings?.autoDeleteMinutes || 5` treated 0 (immediate deletion)
  // as falsy and silently fell back to a 5-minute delay. Number.isFinite
  // correctly keeps 0 as 0.
  const stored = settings?.autoDeleteMinutes;
  const minutes = Number.isFinite(stored) ? stored : 5;
  return new Date(completedAt.getTime() + minutes * 60 * 1000);
}

async function enqueuePending(upload, actorId) {
  upload.acceptedAt = new Date();
  await PendingQueue.findOneAndUpdate(
    { uploadId: upload._id },
    { $set: { centerId: upload.centerId, sequenceNumber: upload.sequenceNumber, priority: upload.priority, acceptedBy: actorId, acceptedAt: upload.acceptedAt } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
}

async function finalizeCompleted(upload, actorId, printer = null) {
  const completedAt = new Date();
  const deleteAt = await autoDeleteAt(upload.centerId, completedAt);
  upload.status = 'completed';
  upload.completedAt = completedAt;
  upload.deleteAt = deleteAt;
  upload.printedBy = upload.printedBy || String(actorId);
  upload.printerId = printer?._id || upload.printerId || null;
  upload.printerName = printer?.name || upload.printerName || '';
  if (upload.printStartedAt) upload.printTimeSeconds = Math.max(0, Math.round((completedAt - upload.printStartedAt) / 1000));
  await PendingQueue.deleteOne({ uploadId: upload._id });
  const completedQueue = await CompletedQueue.findOneAndUpdate(
    { uploadId: upload._id },
    { $set: {
      centerId: upload.centerId, printerJobId: upload.printerJobId || null, printedBy: actorId,
      printerName: upload.printerName, pages: upload.pages, copies: upload.copies,
      printDurationSeconds: upload.printTimeSeconds, printedAt: completedAt, deleteAt,
    } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  const deleteJob = await DeleteJob.findOneAndUpdate(
    { uploadId: upload._id }, { $set: { centerId: upload.centerId, runAt: deleteAt, status: 'scheduled', error: '' } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
  scheduleDeleteJob(deleteJob);
  await snapshotReports(upload.centerId, completedAt);
  return { completedQueue, deleteJob };
}

async function transitionUpload({ upload, status, actorId, printer = null, reason = '' }) {
  if (!transitions[upload.status]?.has(status)) {
    throw new ApiError(409, `A ${upload.status} request cannot transition to ${status}.`);
  }
  const previousStatus = upload.status;
  if (status === 'pending') await enqueuePending(upload, actorId);
  if (status === 'printing') {
    upload.printStartedAt = new Date();
    await PendingQueue.deleteOne({ uploadId: upload._id });
  }
  if (status === 'completed') await finalizeCompleted(upload, actorId, printer);
  else {
    upload.status = status;
    if (status === 'rejected') upload.rejectionReason = reason.trim();
    if (status !== 'completed') {
      upload.completedAt = null;
      upload.deleteAt = null;
    }
  }
  await upload.save();
  await publishUploadTransition({ upload, previousStatus, status, actorId, reason });
  return upload;
}

module.exports = { transitionUpload, finalizeCompleted, autoDeleteAt, publishUploadTransition };