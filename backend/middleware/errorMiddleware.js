const multer = require('multer');
const ApiError = require('../utils/apiError');
const { cleanupTemporaryFiles } = require('./uploadMiddleware');

function notFound(req, res) {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
}

async function errorHandler(error, req, res, next) { // eslint-disable-line no-unused-vars
  let statusCode = error.statusCode || 500;
  let message = error.message || 'An unexpected server error occurred.';
  if (error instanceof multer.MulterError) {
    const multerErrors = {
      LIMIT_FILE_SIZE: [413, 'File size must not exceed 25 MB.'],
      LIMIT_FILE_COUNT: [400, 'Too many files were selected for this upload.'],
      LIMIT_PART_COUNT: [400, 'This upload contains too many fields or files.'],
      LIMIT_UNEXPECTED_FILE: [400, 'Unexpected upload field. Please select the files again.'],
      LIMIT_FIELD_VALUE: [400, 'One of the upload fields is too large.'],
      LIMIT_FIELD_COUNT: [400, 'This upload contains too many fields.'],
    };
    [statusCode, message] = multerErrors[error.code] || [400, 'The upload could not be processed.'];
  }
  if (error.name === 'ValidationError') { statusCode = 400; message = 'Validation failed.'; }
  if (error.name === 'CastError') { statusCode = 400; message = 'Invalid resource identifier.'; }
  if (error.code === 11000) { statusCode = 409; message = 'A record with those details already exists.'; }
  await cleanupTemporaryFiles(req).catch((cleanupError) => console.error('Temporary upload cleanup failed:', cleanupError.message));
  if (!(error instanceof ApiError) && statusCode >= 500) console.error(error);
  res.status(statusCode).json({ success: false, message, ...(error.details ? { details: error.details } : {}) });
}

module.exports = { notFound, errorHandler };
