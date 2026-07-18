const path = require('path');
const fs = require('fs');
const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const DeleteJob = require('../models/DeleteJob');
const QRCode = require('../models/QRCode');
const { nextPublicId } = require('../utils/ids');
const { fileExtension, canonicalMimeType, moveUploadedFile, removeFile, validateStoredFile } = require('../utils/files');
const { serializeUpload } = require('../utils/serializers');
const { getPublicCenterByCode } = require('../services/centerService');
const { verifyQrPayload, hashToken } = require('../utils/crypto');
const { transitionUpload } = require('../services/printWorkflowService');
const { completePrinterJob, cancelPrinterJob } = require('../services/printerService');
const { emitToCenter } = require('../services/socketService');
const { emitRefreshEvents } = require('../services/realtimeService');
const { recordActivity, recordAudit, notifyCenter } = require('../services/auditService');
const { uploadsRoot } = require('../utils/uploadPaths');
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
  return {
    requestId: upload.requestId,
    fileName: upload.originalFileName,
    status: upload.status,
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

async function createOnePublicUpload({ file, key, center, activeQr, settings }) {
  const existing = await PrintRequest.findOne({ centerId: center._id, idempotencyKey: key });
  if (existing) {
    await removeFile(file.path);
    return { upload: existing, created: false };
  }

  let finalPath = null;
  try {
    const extension = fileExtension(file.originalname);
    if (!await validateStoredFile(file.path, extension)) throw new ApiError(415, 'The uploaded file content does not match its declared type.');
    finalPath = await moveUploadedFile(file, path.join(uploadsRoot, center.shopId));
    const { sequence, value: requestId } = await nextPublicId('request', 'REQ');
    let upload;
    try {
      upload = await PrintRequest.create({
        centerId: center._id,
        shopId: center.shopId,
        requestId,
        sequenceNumber: sequence,
        idempotencyKey: key,
        qrId: activeQr._id,
        customerName: settings.customerName,
        customerMobile: settings.customerMobile,
        originalFileName: file.originalname,
        storedFileName: path.basename(finalPath),
        filePath: finalPath,
        fileType: canonicalMimeType(extension),
        mimeType: canonicalMimeType(extension),
        extension,
        fileSize: file.size,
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
      const duplicate = await PrintRequest.findOne({ centerId: center._id, idempotencyKey: key });
      if (!duplicate) throw error;
      await removeFile(finalPath);
      return { upload: duplicate, created: false };
    }

    await publishCreatedUpload(center, upload);
    return { upload, created: true };
  } catch (error) {
    await removeFile(finalPath || file.path).catch(() => undefined);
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

    const settled = await Promise.allSettled(files.map((file, index) => createOnePublicUpload({
      file,
      key: files.length === 1 ? batchKey : `${batchKey}:${index + 1}`,
      center,
      activeQr,
      settings,
    })));
    const rejected = settled.find((result) => result.status === 'rejected');
    if (rejected?.status === 'rejected') throw rejected.reason;
    const results = settled.map((result) => result.value);
    const createdCount = results.filter((result) => result.created).length;
    const receipts = results.map((result) => publicUploadReceipt(result.upload));
    res.status(createdCount ? 201 : 200).json({
      success: true,
      message: createdCount ? `${createdCount === 1 ? 'File' : `${createdCount} files`} sent to the print center successfully.` : 'This upload was already received.',
      printCenter: { centerCode: center.centerCode, printCenterName: center.name },
      printRequest: receipts[0],
      printRequests: receipts,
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
  const [items, total] = await Promise.all([PrintRequest.find(filter).sort({ createdAt: -1 }).skip((page - 1) * limit).limit(limit), PrintRequest.countDocuments(filter)]);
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
  const filePath = path.resolve(request.filePath || '');
  if (!filePath.startsWith(`${uploadsRoot}${path.sep}`) || !fs.existsSync(filePath)) throw new ApiError(404, 'Document file not found.');
  res.type(canonicalMimeType(request.extension || fileExtension(request.originalFileName)));
  res.setHeader('Content-Disposition', `inline; filename*=UTF-8''${encodeURIComponent(request.originalFileName)}`);
  res.sendFile(filePath);
});

const deletePrintRequest = asyncHandler(async (req, res) => {
  const request = await PrintRequest.findOne({ _id: req.params.id, centerId: centerScope(req) });
  if (!request) throw new ApiError(404, 'Print request not found.');
  if (request.status === 'printing') throw new ApiError(409, 'A printing request cannot be deleted.');
  const filePath = path.resolve(request.filePath || '');
  if (filePath.startsWith(`${uploadsRoot}${path.sep}`)) await removeFile(filePath);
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
