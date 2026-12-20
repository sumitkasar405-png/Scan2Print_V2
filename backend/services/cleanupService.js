const cron = require('node-cron');
const path = require('path');
const fs = require('fs/promises');
const DeleteJob = require('../models/DeleteJob');
const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const PrinterJob = require('../models/PrinterJob');
const { removeFile } = require('../utils/files');
const { uploadsRoot } = require('../utils/uploadPaths');
const { deleteFile, deleteFiles } = require('./supabaseStorage');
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
  const artifacts = [];
  // A batch stores its real artifacts in files[]. The legacy fields are kept
  // as a fallback for older records, but must never be the only source.
  const storedFiles = upload.files?.length ? upload.files : [upload];
  for (const file of storedFiles) {
    let storagePath = file.storagePath;
    if (!storagePath && file.filePath?.startsWith('supabase://')) {
      storagePath = file.filePath.replace('supabase://', '');
    }
    if (storagePath && !storagePath.startsWith('local://')) artifacts.push(storagePath);

    const localPath = storagePath?.startsWith('local://')
      ? storagePath.replace('local://', '')
      : (file.filePath && !file.filePath.startsWith('supabase://') ? file.filePath : null);
    if (localPath) {
      const directory = path.dirname(localPath);
      const stem = path.basename(localPath, path.extname(localPath));
      artifacts.push(localPath, path.join(directory, `${stem}.thumb.png`),
        path.join(directory, '_thumbnails', `${stem}.png`), path.join(directory, '_tmp', `${stem}.tmp`));
    }
  }
  
  // Legacy local file artifacts (for backward compatibility)
  const source = safeUploadPath(upload?.filePath);
  if (source && !artifacts.includes(source)) {
    const directory = path.dirname(source);
    const stem = path.basename(source, path.extname(source));
    artifacts.push(
      source,
      path.join(directory, `${stem}.thumb.png`),
      path.join(directory, '_thumbnails', `${stem}.png`),
      path.join(directory, '_tmp', `${stem}.tmp`)
    );
  }
  
  // Remote object keys are not filesystem paths and must be preserved. Only
  // local paths are accepted through the uploads-root boundary check.
  return [...new Set(artifacts.map((artifact) => {
    if (artifact && !path.isAbsolute(artifact) && !artifact.startsWith(`${uploadsRoot}${path.sep}`)) {
      return artifact;
    }
    return safeUploadPath(artifact);
  }).filter(Boolean))];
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

// Windows file deletion with retry for EPERM/locking issues
async function deleteFileWithRetry(filePath, maxRetries = 3, baseDelay = 100) {
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      await fs.unlink(filePath);
      return true;
    } catch (error) {
      if (error.code === 'ENOENT') return true; // File already gone
      if (error.code === 'EPERM' || error.code === 'EBUSY') {
        if (attempt < maxRetries) {
          const delay = baseDelay * Math.pow(2, attempt); // Exponential backoff
          await new Promise(resolve => setTimeout(resolve, delay));
          continue;
        }
      }
      // For other errors or max retries reached, log and continue
      console.error(`Failed to delete ${filePath} after ${maxRetries + 1} attempts:`, error.message);
      return false;
    }
  }
  return false;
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
      // Do not remove the database record until every primary artifact has
      // been removed. A failed storage call must remain retryable.
      const artifacts = relatedUploadArtifacts(upload);
      for (const filePath of artifacts) {
        if (filePath.startsWith(`${uploadsRoot}${path.sep}`)) {
          const deleted = await deleteFileWithRetry(filePath);
          if (!deleted) throw new Error(`Unable to delete local upload artifact: ${filePath}`);
        } else {
          const deleted = await deleteFile(filePath);
          if (!deleted) throw new Error(`Unable to delete remote upload artifact: ${filePath}`);
        }
      }
      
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
