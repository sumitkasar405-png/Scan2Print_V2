const mongoose = require('mongoose');


// ================= PRINT REQUEST SCHEMA =================

const printRequestSchema = new mongoose.Schema(
  {

    // ================= PRINT CENTER =================

    centerId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'PrintCenter',
      required: true
    },

    shopId: { type: String, required: true, uppercase: true, index: true },


    // ================= CUSTOMER DETAILS =================

    requestId: { type: String, required: true, unique: true, index: true },

    sequenceNumber: { type: Number, required: true, index: true },

    // Customer-facing "today's number" — resets to 1 per QR code, per
    // business day (see utils/businessDay.js). Distinct from
    // sequenceNumber, which stays globally unique/never resets.
    tokenNumber: { type: Number, required: true, index: true },

    // Set only when a customer uploads several files in one batch: all
    // files in that batch share the same tokenNumber, and this holds each
    // file's 1-based position within the batch (shown as "Token 5.1",
    // "Token 5.2", ...). null/undefined for single-file uploads, where the
    // plain tokenNumber is shown with no sub-number.
    tokenSubIndex: { type: Number, default: null },

    // Generated in the customer browser and scoped to the print center.
    // It turns an interrupted upload retry into a read of the original
    // request, rather than a second print job.
    idempotencyKey: { type: String, required: true, maxlength: 160 },

    qrId: { type: mongoose.Schema.Types.ObjectId, ref: 'QRCode', default: null },

    customerName: { type: String, trim: true, default: 'Scan2Print Customer' },

    customerMobile: {
      type: String,
      trim: true,
      default: ''
    },


    // ================= FILE DETAILS =================

    originalFileName: {
      type: String,
      required: true
    },

    storedFileName: {
      type: String,
      required: true
    },

    filePath: {
      type: String,
      required: true
    },

    storagePath: {
      type: String,
      default: null
    },

    fileType: {
      type: String,
      required: true
    },

    mimeType: {
      type: String,
      required: true
    },

    extension: { type: String, required: true, lowercase: true },

    fileSize: {
      type: Number,
      required: true
    },


    // ================= PRINT SETTINGS =================

    copies: {
      type: Number,
      default: 1,
      min: 1
    },

    colorMode: {
      type: String,
      enum: [
        'black-white',
        'color'
      ],
      default: 'black-white'
    },

    paperSize: {
      type: String,
      enum: [
        'A4',
        'A3',
        'Letter',
        'Legal'
      ],
      default: 'A4'
    },

    printSide: {
      type: String,
      enum: [
        'single',
        'double'
      ],
      default: 'single'
    },

    instructions: {
      type: String,
      trim: true,
      default: ''
    },

    orientation: { type: String, enum: ['portrait', 'landscape', 'auto'], default: 'auto' },
    priority: { type: String, enum: ['normal', 'high', 'urgent'], default: 'normal', index: true },
    pages: { type: Number, default: null, min: 1 },


    // ================= REQUEST STATUS =================

    status: {
      type: String,
      enum: [
        'new',
        'pending',
        'printing',
        'completed',
        'rejected',
        'deleted',
        'failed'
      ],
      default: 'new'
    },


    // ================= COMPLETION TIME =================

    completedAt: {
      type: Date,
      default: null
    },

    acceptedAt: { type: Date, default: null },
    printedBy: { type: String, default: '' },
    printerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Printer', default: null },
    printerName: { type: String, default: '' },
    printerJobId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrinterJob', default: null },
    printStartedAt: { type: Date, default: null },
    printTimeSeconds: { type: Number, default: 0 },
    rejectionReason: { type: String, default: '' },


    // ================= AUTO DELETE TIME =================

    deleteAt: {
      type: Date,
      default: null
    }

  },
  {
    timestamps: true,
    collection: 'customeruploads'
  }
);


// ================= EXPORT MODEL =================

printRequestSchema.index({ centerId: 1, status: 1, createdAt: -1 });
printRequestSchema.index({ centerId: 1, idempotencyKey: 1 }, { unique: true });
printRequestSchema.index({ deleteAt: 1 }, { sparse: true });

module.exports = mongoose.models.CustomerUpload || mongoose.model(
  'CustomerUpload',
  printRequestSchema
);
