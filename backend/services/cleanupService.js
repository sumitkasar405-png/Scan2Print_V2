const cron = require('node-cron');
const path = require('path');
const DeleteJob = require('../models/DeleteJob');
const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const PrinterJob = require('../models/PrinterJob');
const { removeFile } = require('../utils/files');
const { uploadsRoot } = require('../utils/uploadPaths');
const { emitToCenter } = require('./socketService');
const { emitRefreshEvents } = require('./realtimeService');
const { recordActivity, notifyCenter } = require('./auditService');

const timers = new Map();
function safeUploadPath(filePath) {
  if (!filePath) return null;
  const resolved = path.resolve(filePath);
  return resolved.startsWith(`${uploadsRoot}${path.sep}`) ? resolved : null;
}

function relatedUploadArtifacts(upload) {
  const source = safeUploadPath(upload?.filePath);
  if (!source) return [];
  const directory = path.dirname(source);
  const stem = path.basename(source, path.extname(source));
  // Preview/thumbnail generators use these colocated paths when enabled by a
  // deployment. Delete only deterministic siblings of this upload; never
  // glob an entire center directory during retention cleanup.
  return [
    source,
    path.join(directory, `${stem}.thumb.png`),
    path.join(directory, '_thumbnails', `${stem}.png`),
    path.join(directory, '_tmp', `${stem}.tmp`),
  ].map(safeUploadPath).filter(Boolean);
}

function scheduleDeleteJob(deleteJob) {
  const id = String(deleteJob._id);
  const existing = timers.get(id);
  if (existing) clearTimeout(existing);
  const delay = Math.max(0, new Date(deleteJob.runAt).getTime() - Date.now());
  // setTimeout has a 32-bit millisecond limit; the cron recovery job handles longer schedules.
  if (delay > 2_147_000_000) return;
  timers.set(id, setTimeout(() => processDueDeleteJobs().catch((error) => console.error('Scheduled deletion failed:', error)), delay + 25));
}

async function deleteUploadArtifact(deleteJob) {
  const claimed = await DeleteJob.findOneAndUpdate(
    { _id: deleteJob._id, status: 'scheduled', runAt: { $lte: new Date() } },
    { $set: { status: 'processing' }, $inc: { attempts: 1 } },
    { returnDocument: 'after' },
  );
  if (!claimed) return false;

  try {
    const upload = await PrintRequest.findById(claimed.uploadId);
    if (upload) {
      await Promise.all(relatedUploadArtifacts(upload).map((filePath) => removeFile(filePath)));
      await Promise.all([
        PendingQueue.deleteOne({ uploadId: upload._id }),
        CompletedQueue.deleteOne({ uploadId: upload._id }),
        PrinterJob.deleteMany({ uploadId: upload._id }),
        PrintRequest.deleteOne({ _id: upload._id }),
      ]);
    }
    claimed.status = 'completed';
    claimed.error = '';
    await claimed.save();
    await recordActivity({ centerId: claimed.centerId, type: 'upload.deleted', message: 'A printed document was permanently deleted by the retention policy.', metadata: { uploadId: String(claimed.uploadId) } });
    await notifyCenter({ centerId: claimed.centerId, type: 'delete', title: 'Document deleted', message: 'A completed document was permanently deleted after its retention period.', metadata: { uploadId: String(claimed.uploadId) } });
    emitToCenter(claimed.centerId, 'upload:deleted', { uploadId: String(claimed.uploadId) });
    emitRefreshEvents(claimed.centerId, 'upload.deleted', { uploadId: String(claimed.uploadId) });
    return true;
  } catch (error) {
    const retry = claimed.attempts < 5;
    claimed.status = retry ? 'scheduled' : 'failed';
    if (retry) claimed.runAt = new Date(Date.now() + Math.min(5 * 60 * 1000, claimed.attempts * 60 * 1000));
    claimed.error = error.message;
    await claimed.save();
    throw error;
  } finally {
    const timer = timers.get(String(deleteJob._id));
    if (timer) clearTimeout(timer);
    timers.delete(String(deleteJob._id));
    if (claimed.status === 'scheduled' && claimed.runAt > new Date()) scheduleDeleteJob(claimed);
  }
}

async function processDueDeleteJobs() {
  const jobs = await DeleteJob.find({ status: 'scheduled', runAt: { $lte: new Date() } }).sort({ runAt: 1 }).limit(100);
  await Promise.all(jobs.map((job) => deleteUploadArtifact(job).catch((error) => console.error(`Delete job ${job._id} failed:`, error.message))));
}

async function startCleanupService() {
  const scheduled = await DeleteJob.find({ status: 'scheduled' }).select('_id runAt centerId uploadId');
  scheduled.forEach(scheduleDeleteJob);
  await processDueDeleteJobs();
  cron.schedule('*/5 * * * * *', () => processDueDeleteJobs().catch((error) => console.error('Cleanup service error:', error)));
  console.log('Scan2Print retention scheduler started');
}

module.exports = { startCleanupService, processDueDeleteJobs, scheduleDeleteJob, deleteUploadArtifact };
