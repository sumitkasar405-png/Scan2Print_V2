const express = require('express');

const router = express.Router();

const authMiddleware = require(
  '../middleware/authMiddleware'
);

const { upload, enforceUploadRequestSize } = require(
  '../middleware/uploadMiddleware'
);

const {
  createPrintRequest,
  getPrintRequests,
  getPrintRequestById,
  updatePrintRequestStatus,
  getPrintRequestDocument,
  deletePrintRequest
} = require(
  '../controllers/printRequestController'
);


// ================= CREATE PRINT REQUEST =================

router.post(
  '/',
  enforceUploadRequestSize,
  upload.fields([
    { name: 'document', maxCount: 1 },
    { name: 'documents', maxCount: Number(process.env.MAX_FILES_PER_UPLOAD || 10) },
  ]),
  createPrintRequest
);


// ================= GET ALL PRINT REQUESTS =================

router.get(
  '/',
  authMiddleware,
  getPrintRequests
);


// ================= GET SECURE DOCUMENT =================

router.get(
  '/:id/document',
  authMiddleware,
  getPrintRequestDocument
);


// ================= GET SINGLE PRINT REQUEST =================

router.get(
  '/:id',
  authMiddleware,
  getPrintRequestById
);


// ================= UPDATE PRINT REQUEST STATUS =================

router.patch(
  '/:id/status',
  authMiddleware,
  updatePrintRequestStatus
);

router.delete('/:id', authMiddleware, deletePrintRequest);


// ================= EXPORT ROUTER =================

module.exports = router;
