const path = require('path');
const fs = require('fs');
const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const DeleteJob = require('../models/DeleteJob');
const QRCode = require('../models/QRCode');
const { nextPublicId, nextTokenNumber } = require('../utils/ids');
const { getBusinessDateKey } = require('../utils/businessDay');
const { fileExtension, canonicalMimeType, removeFile, validateStoredFile } = require('../utils/files');
const { uploadsRoot } = require('../utils/uploadPaths');
const { serializeUpload } = require('../utils/serializers');
const { getPublicCenterByCode } = require('../services/centerService');
const { verifyQrPayload, hashToken } = require('../utils/crypto');
const { transitionUpload } = require('../services/printWorkflowService');
const { completePrinterJob, cancelPrinterJob } = require('../services/printerService');
const { emitToCenter } = require('../services/socketService');
const { emitRefreshEvents } = require('../services/realtimeService');
const { recordActivity, recordAudit, notifyCenter } = require('../services/auditService');
const { uploadFile, deleteFile, deleteFiles } = require('../services/supabaseStorage');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

const centerScope = (req) => req.center._id;
const allowed = (value, values, fallback) => values.includes(value) ? value : fallback;
const idempotencyKeyPattern = /^[A-Za-z0-9._:-]{16,150}$/;

function uploadedFiles(req) {
  if (Array.isArray(req.files)) return req.files;
  if (req.files && typeof req.files === 'object') return [
    ...(req.files.document || []),
    ...(req.files.documents || []),
  ];
  return req.file ? [req.file] : [];
}

function publicUploadReceipt(upload) {
  // For backward compatibility, return first file receipt
  // New API should use the full upload object with files array
  const firstFile = upload.files && upload.files.length > 0 ? upload.files[0] : null;
  return {
    requestId: upload.requestId,
    fileName: firstFile?.originalFileName || upload.originalFileName,
    status: upload.status,
    tokenNumber: upload.tokenNumber,
    tokenSubIndex: firstFile?.fileIndex ?? upload.tokenSubIndex ?? null,
    fileCount: upload.fileCount ?? 1,
  };
}

function text(value, maxLength) {
  return String(value || '').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, maxLength);
}

async function resolveActiveQr(center, suppliedToken) {
  const baseFilter = {
    centerId: center._id,
    active: true,
    $or: [{ expiresAt: null }, { expiresAt: { $gt: new Date() } }],
  };
  if (!suppliedToken) {
    throw new ApiError(403, 'Please scan the print center\'s QR code before uploading.');
  }

  const payload = verifyQrPayload(suppliedToken);
  if (!payload || payload.centerId !== String(center._id) || (payload.expiresAt && payload.expiresAt <= Date.now())) {
    throw new ApiError(403, 'QR code is invalid or expired.');
  }
  const qr = await QRCode.findOne({ ...baseFilter, qrId: payload.qrId, tokenHash: hashToken(suppliedToken) }).select('+tokenHash');
  if (!qr) throw new ApiError(403, 'QR code is disabled or expired.');
  return qr;
}

async function publishCreatedUpload(center, upload) {
  const serialized = serializeUpload(upload);

  // The upload is durable before this point. Notify the dashboard before
  // best-effort audit/notification writes so a slow secondary collection can
  // never make a customer wait or hide a newly received job.
  emitToCenter(center._id, 'upload:new', serialized);
  emitRefreshEvents(center._id, 'upload.created', { uploadId: String(upload._id), status: upload.status });

  try {
    const results = await Promise.allSettled([
      recordActivity({ centerId: center._id, type: 'upload.created', message: `New customer upload ${upload.requestId} received.`, metadata: { uploadId: String(upload._id), requestId: upload.requestId } }),
      notifyCenter({ centerId: center._id, type: 'upload', title: 'New upload request', message: `${upload.requestId} is ready for review.`, metadata: { uploadId: String(upload._id), requestId: upload.requestId } }),
    ]);
    const failed = results.find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected') throw failed.reason;
  } catch (error) {
    // The document has already been committed. A transient notification or
    // analytics failure must not turn that successful upload into a lost file.
    console.error(`Unable to publish upload ${upload.requestId}:`, error.message);
  }
}

// A stalled MongoDB command (dropped connection, VM/WSL network blip, pool
// exhaustion) has no guaranteed upper bound even with driver-level socket
// timeouts configured — belt-and-braces, this makes absolutely sure the
// customer never sees an infinite "Uploading 0%" spinner: either the upload
// finishes inside this window, or the request fails with a real, retryable
// error and any already-saved file is cleaned up.
const UPLOAD_HARD_TIMEOUT_MS = Number(process.env.UPLOAD_HARD_TIMEOUT_MS || 25000);

function withHardTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new ApiError(503, message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/**
 * Creates a single PrintRequest document with multiple files (batch upload)
 * For backward compatibility, single-file uploads also work
 */
async function createBatchUpload({ files, batchKey, center, activeQr, settings, tokenNumber }) {
  // Check if this batch was already processed (idempotency)
  const existing = await PrintRequest.findOne({ centerId: center._id, idempotencyKey: batchKey });
  if (existing) {
    // Clean up temp files
    await Promise.all(files.map(file => file.path ? fs.promises.unlink(file.path).catch(() => undefined) : Promise.resolve()));
    return { upload: existing, created: false };
  }

  let storagePaths = [];
  const run = async () => {
    // Process each file: validate, upload to storage, prepare file objects
    const fileObjects = [];
    
    for (let index = 0; index < files.length; index++) {
      const file = files[index];
      const extension = fileExtension(file.originalname);
      
      // Validate file content matches declared type
      if (!await validateStoredFile(file.path, extension)) {
        throw new ApiError(415, `The uploaded file "${file.originalname}" content does not match its declared type.`);
      }

      // Read file buffer and upload to Supabase (or local fallback)
      const fileBuffer = await fs.promises.readFile(file.path);
      const { storagePath: sp, localPath, size, isSupabase } = await uploadFile(
        fileBuffer, 
        center.shopId, 
        file.originalname, 
        canonicalMimeType(extension)
      );
      storagePaths.push(sp);
      
      // Clean up temp file after successful upload
      await fs.promises.unlink(file.path).catch(() => undefined);

      // Build file object with per-file settings (inherit from batch settings)
      fileObjects.push({
        fileIndex: index,
        originalFileName: file.originalname,
        storedFileName: path.basename(file.originalname),
        filePath: sp,
        storagePath: sp,
        fileType: canonicalMimeType(extension),
        mimeType: canonicalMimeType(extension),
        extension,
        fileSize: size,
        copies: settings.copies,
        colorMode: settings.colorMode,
        paperSize: settings.paperSize,
        printSide: settings.printSide,
        orientation: settings.orientation,
        priority: settings.priority,
        instructions: settings.instructions,
        pages: null,
        status: 'new',
      });
    }

    const { sequence, value: requestId } = await nextPublicId('request', 'REQ');
    let upload;
    
    try {
      upload = await PrintRequest.create({
        centerId: center._id,
        shopId: center.shopId,
        requestId,
        sequenceNumber: sequence,
        tokenNumber,
        tokenSubIndex: null, // Not used for batch uploads
        idempotencyKey: batchKey,
        qrId: activeQr._id,
        customerName: settings.customerName,
        customerMobile: settings.customerMobile,
        files: fileObjects,
        // Legacy single-file fields (for backward compatibility with existing code)
        // These are populated from the first file for backward compatibility
        originalFileName: fileObjects[0]?.originalFileName,
        storedFileName: fileObjects[0]?.storedFileName,
        filePath: fileObjects[0]?.filePath,
        storagePath: fileObjects[0]?.storagePath,
        fileType: fileObjects[0]?.fileType,
        mimeType: fileObjects[0]?.mimeType,
        extension: fileObjects[0]?.extension,
        fileSize: fileObjects[0]?.fileSize,
        copies: settings.copies,
        colorMode: settings.colorMode,
        paperSize: settings.paperSize,
        printSide: settings.printSide,
        orientation: settings.orientation,
        priority: settings.priority,
        instructions: settings.instructions,
        pages: null,
        status: 'new',
      });
    } catch (error) {
      if (error?.code !== 11000) throw error;
      const duplicate = await PrintRequest.findOne({ centerId: center._id, idempotencyKey: batchKey });
      if (!duplicate) throw error;
      // Clean up storage paths on duplicate
      await Promise.all(storagePaths.map(sp => deleteFile(sp).catch(() => undefined)));
      return { upload: duplicate, created: false };
    }

    await publishCreatedUpload(center, upload);
    return { upload, created: true };
  };

  const runPromise = run();
  let timedOut = false;
  runPromise.catch((backgroundError) => {
    if (timedOut) console.error('Upload finished processing after the client had already timed out:', backgroundError?.message || backgroundError);
  });

  try {
    return await withHardTimeout(
      runPromise,
      UPLOAD_HARD_TIMEOUT_MS,
      'The server took too long to process this upload. Please try again.',
    );
  } catch (error) {
    if (error?.statusCode === 503) timedOut = true;
    // Clean up storage paths on error
    await Promise.all(storagePaths.map(sp => deleteFile(sp).catch(() => undefined)));
    await Promise.all(files.map(file => file.path ? fs.promises.unlink(file.path).catch(() => undefined) : Promise.resolve()));
    throw error;
  }
}

const createPrintRequest = asyncHandler(async (req, res) => {
  const files = uploadedFiles(req);
  if (!files.length) throw new ApiError(400, 'Please select at least one document to upload.');
  try {
    const totalBytes = files.reduce((total, file) => total + Number(file.size || 0), 0);
    const maximumBatchBytes = Number(process.env.MAX_UPLOAD_BATCH_BYTES || 100 * 1024 * 1024);
    if (!Number.isSafeInteger(totalBytes) || totalBytes > maximumBatchBytes) {
      throw new ApiError(413, 'The selected files are too large to upload together. Please send a smaller batch.');
    }
    const batchKey = text(req.get('idempotency-key') || req.body.idempotencyKey, 150);
    if (!idempotencyKeyPattern.test(batchKey)) throw new ApiError(400, 'This upload could not be verified. Please try again.');

    const requested = await getPublicCenterByCode(req.body.centerCode);
    if (!requested || requested.center.status !== 'active') throw new ApiError(404, 'Print center not found or unavailable.');
    const { center } = requested;
    const activeQr = await resolveActiveQr(center, text(req.body.qrToken || req.get('x-qr-token'), 4096));
    if (center.qrId && !activeQr) throw new ApiError(403, 'This center is not accepting QR uploads.');

    const copies = Number.parseInt(req.body.copies, 10);
    if (!Number.isInteger(copies) || copies < 1 || copies > 100) throw new ApiError(400, 'Copies must be between 1 and 100.');
    const rawMobile = text(req.body.customerMobile, 30);
    const settings = {
      copies,
      customerName: text(req.body.customerName, 120) || 'Scan2Print Customer',
      customerMobile: /^0+$/.test(rawMobile) ? '' : rawMobile,
      colorMode: allowed(req.body.colorMode, ['black-white', 'color'], 'black-white'),
      paperSize: allowed(req.body.paperSize, ['A4', 'A3', 'Letter', 'Legal'], 'A4'),
      printSide: allowed(req.body.printSide, ['single', 'double'], 'single'),
      orientation: allowed(req.body.orientation, ['portrait', 'landscape', 'auto'], 'auto'),
      priority: allowed(req.body.priority, ['normal', 'high', 'urgent'], 'normal'),
      instructions: text(req.body.instructions, 1000),
    };

    // One token per upload batch (not one per file): if the customer sends
    // 3 photos in a single upload, they see one number ("Token 5") with the
    // files inside distinguished as 5.1/5.2/5.3, instead of 3 separate,
    // confusing token numbers at the print counter.
    const tokenNumber = await nextTokenNumber(activeQr._id, getBusinessDateKey());

    // Create a SINGLE PrintRequest document with all files in the batch
    const result = await createBatchUpload({ 
      files, 
      batchKey, 
      center, 
      activeQr, 
      settings, 
      tokenNumber 
    });
    
    const receipt = publicUploadReceipt(result.upload);
    res.status(result.created ? 201 : 200).json({
      success: true,
      message: result.created 
        ? `${files.length === 1 ? 'File' : `${files.length} files`} sent to the print center successfully.` 
        : 'This upload was already received.',
      printCenter: { centerCode: center.centerCode, printCenterName: center.name },
      printRequest: receipt,
      printRequests: [receipt],
    });
  } catch (error) {
    await Promise.all(files.map((file) => removeFile(file.path).catch(() => undefined)));
    throw error;
  }
});

const getPrintRequests = asyncHandler(async (req, res) => {
  const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 100));
  const filter = { centerId: centerScope(req) };
  if (req.query.status) filter.status = String(req.query.status);
  if (req.query.search) {
    const search = new RegExp(String(req.query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
    filter.$or = [{ requestId: search }, { originalFileName: search }, { customerName: search }];
  }
  // Sort by sequenceNumber (the order requests were actually created in),
  // not createdAt: two uploads created in the same millisecond can otherwise
  // land in an order that depends on storage/insert timing and can even
  // flip between refreshes.
  const [items, total] = await Promise.all([PrintRequest.find(filter).sort({ sequenceNumber: -1 }).skip((page - 1) * limit).limit(limit), PrintRequest.countDocuments(filter)]);
  res.json({ success: true, message: 'Print requests fetched successfully.', requests: items.map(serializeUpload), pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

const getPrintRequestById = asyncHandler(async (req, res) => {
  const request = await PrintRequest.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!request) throw new ApiError(404, 'Print request not found.');
  res.json({ success: true, request: serializeUpload(request) });
});

const updatePrintRequestStatus = asyncHandler(async (req, res) => {
  const request = await PrintRequest.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!request) throw new ApiError(404, 'Print request not found.');
  const nextStatus = String(req.body.status || '');
  const previousStatus = request.status;
  let updated;
  if (nextStatus === 'printing' && !request.printerJobId) {
    throw new ApiError(409, 'Use the Print action to submit this document to a real printer.');
  }
  if (nextStatus === 'completed' && request.printerJobId) {
    const job = await completePrinterJob({ centerId: req.center._id, jobId: request.printerJobId, actorId: req.user._id, status: 'completed' });
    updated = await PrintRequest.findById(job.uploadId);
  } else if (nextStatus === 'pending' && previousStatus === 'printing' && request.printerJobId) {
    const job = await cancelPrinterJob({ centerId: req.center._id, jobId: request.printerJobId, actorId: req.user._id });
    updated = await PrintRequest.findById(job.uploadId);
  } else {
    updated = await transitionUpload({ upload: request, status: nextStatus, actorId: req.user._id, reason: String(req.body.reason || '') });
  }
  await recordAudit(req, { centerId: req.center._id, action: 'upload.status.updated', entityType: 'CustomerUpload', entityId: updated._id, before: { status: previousStatus }, after: { status: updated.status } });
  res.json({ success: true, message: 'Print request status updated successfully.', request: serializeUpload(updated) });
});

const getPrintRequestDocument = asyncHandler(async (req, res) => {
  const request = await PrintRequest.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!request) throw new ApiError(404, 'Print request not found.');

  // Support multi-file batches: allow specifying fileIndex query parameter
  // Default to 0 for backward compatibility (first file / legacy single-file)
  const fileIndex = Math.max(0, Number.parseInt(req.query.fileIndex, 10) || 0);
  
  // Get the specific file (uses virtual allFiles which handles both legacy and multi-file)
  const files = request.allFiles;
  if (!files.length) {
    throw new ApiError(404, 'No files found in this request.');
  }
  
  if (fileIndex >= files.length) {
    throw new ApiError(404, `File index ${fileIndex} not found. This request has ${files.length} file(s).`);
  }
  
  const file = files[fileIndex];
  
  // Support both legacy local file paths and new Supabase storage paths.
  // Older local uploads may contain an absolute path, while newer local
  // records can use the explicit local:// prefix. Check local storage first
  // so an enabled Supabase client never misinterprets a filesystem path.
  let storagePath = file.storagePath;
  if (!storagePath && file.filePath?.startsWith('supabase://')) {
    storagePath = file.filePath.replace('supabase://', '');
  }

  const storedLocalPath = String(file.filePath || file.storagePath || '');
  const localCandidate = storedLocalPath.startsWith('local://')
    ? storedLocalPath.slice('local://'.length)
    : storedLocalPath;
  const filePath = path.resolve(localCandidate || '');
  const isLocalPath = filePath.startsWith(`${uploadsRoot}${path.sep}`);

  if (isLocalPath) {
    if (!fs.existsSync(filePath)) throw new ApiError(404, 'Document file not found on this print server.');
    res.type(canonicalMimeType(file.extension || fileExtension(file.originalFileName)));
    res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(file.originalFileName)}`);
    return res.sendFile(filePath);
  }

  if (!storagePath) {
    throw new ApiError(404, 'Document file not found.');
  }
  
  // Generate signed URL for Supabase storage (1 hour expiry)
  const { getSignedUrl } = require('../services/supabaseStorage');
  let signedUrl;
  try {
    signedUrl = await getSignedUrl(storagePath, 3600);
  } catch (error) {
    console.error(`Unable to create document URL for ${request.requestId}:`, error.message);
    throw new ApiError(404, 'The document is no longer available.');
  }
  
  // Redirect to signed URL for secure download
  res.redirect(signedUrl);
});

const deletePrintRequest = asyncHandler(async (req, res) => {
  const request = await PrintRequest.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!request) throw new ApiError(404, 'Print request not found.');
  if (request.status === 'printing') throw new ApiError(409, 'A printing request cannot be deleted.');
  
  // Delete all files from storage (both legacy single-file and new multi-file batches)
  const files = request.allFiles;
  for (const file of files) {
    let storagePath = file.storagePath;
    if (!storagePath && file.filePath?.startsWith('supabase://')) {
      storagePath = file.filePath.replace('supabase://', '');
    }
    if (storagePath) {
      await deleteFile(storagePath).catch((error) => console.error('Supabase delete failed:', error.message));
    }
    
    // Also clean up legacy local file if it exists
    const filePath = path.resolve(file.filePath || '');
    if (filePath.startsWith(`${uploadsRoot}${path.sep}`)) await removeFile(filePath);
  }
  
  await Promise.all([
    PendingQueue.deleteOne({ uploadId: request._id }),
    CompletedQueue.deleteOne({ uploadId: request._id }),
    DeleteJob.deleteOne({ uploadId: request._id }),
    PrintRequest.deleteOne({ _id: request._id }),
  ]);
  await recordAudit(req, { centerId: req.center._id, action: 'upload.deleted', entityType: 'CustomerUpload', entityId: request._id });
  emitToCenter(req.center._id, 'upload:deleted', { uploadId: String(request._id) });
  emitRefreshEvents(req.center._id, 'upload.deleted', { uploadId: String(request._id) });
  res.json({ success: true, message: 'Print request deleted permanently.' });
});

module.exports = { createPrintRequest, getPrintRequests, getPrintRequestById, updatePrintRequestStatus, getPrintRequestDocument, deletePrintRequest };
