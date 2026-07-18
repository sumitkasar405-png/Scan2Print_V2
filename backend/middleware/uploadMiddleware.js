const multer = require('multer');
const path = require('path');
const fs = require('fs');
const { randomUUID } = require('crypto');
const { allowedExtensions, fileExtension, sanitizeOriginalFileName, hasAcceptedBrowserMimeType } = require('../utils/files');
const { temporaryDirectory } = require('../utils/uploadPaths');
const ApiError = require('../utils/apiError');

fs.mkdirSync(temporaryDirectory, { recursive: true });

const storage = multer.diskStorage({
  destination: (req, file, callback) => callback(null, temporaryDirectory),
  filename: (req, file, callback) => callback(null, `${randomUUID()}${fileExtension(file.originalname)}`),
});

const upload = multer({
  storage,
  limits: {
    fileSize: Number(process.env.MAX_UPLOAD_BYTES || 25 * 1024 * 1024),
    files: Number(process.env.MAX_FILES_PER_UPLOAD || 10),
    fields: 20,
    parts: Number(process.env.MAX_MULTIPART_PARTS || 30),
    fieldSize: 16 * 1024,
  },
  fileFilter: (req, file, callback) => {
    // Safari and several Android file pickers frequently report a generic MIME
    // type. Accept the allowed extension here, then verify the actual bytes in
    // the controller before moving the file into center storage.
    file.originalname = sanitizeOriginalFileName(file.originalname);
    const valid = allowedExtensions.has(fileExtension(file.originalname)) && hasAcceptedBrowserMimeType(file.mimetype);
    callback(valid ? null : new ApiError(415, 'Unsupported file type.'), valid);
  },
});

function filesFromRequest(req) {
  if (Array.isArray(req?.files)) return req.files;
  if (req?.files && typeof req.files === 'object') return Object.values(req.files).flat();
  return req?.file ? [req.file] : [];
}

function enforceUploadRequestSize(req, res, next) {
  const declaredLength = Number(req.get('content-length') || 0);
  const maximumBatchBytes = Number(process.env.MAX_UPLOAD_BATCH_BYTES || 100 * 1024 * 1024);
  // Multipart boundaries and form fields add a small amount of overhead to
  // the sum of file bytes. Browsers send Content-Length for FormData, so this
  // rejects oversized requests before Multer allocates disk space.
  const maximumRequestBytes = maximumBatchBytes + 1024 * 1024;
  if (Number.isFinite(declaredLength) && declaredLength > maximumRequestBytes) {
    return next(new ApiError(413, 'The selected files are too large to upload together. Please send a smaller batch.'));
  }
  return next();
}

async function cleanupTemporaryFiles(req) {
  await Promise.all(filesFromRequest(req).map(async (file) => {
    if (!file?.path || path.dirname(path.resolve(file.path)) !== temporaryDirectory) return;
    await fs.promises.unlink(file.path).catch((error) => {
      if (error.code !== 'ENOENT') throw error;
    });
  }));
}

module.exports = { upload, enforceUploadRequestSize, cleanupTemporaryFiles };
