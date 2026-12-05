const mongoose = require('mongoose');


// ================= FILE SUB-SCHEMA =================
// Represents a single file within a batch upload request

const fileSchema = new mongoose.Schema(
  {
    // File identification
    fileIndex: { type: Number, required: true }, // 0-based position in batch
    
    // File metadata
    originalFileName: { type: String, required: true },
    storedFileName: { type: String, required: true },
    filePath: { type: String, required: true },        // Legacy path (local or supabase://)
    storagePath: { type: String, default: null },       // Supabase storage path
    fileType: { type: String, required: true },
    mimeType: { type: String, required: true },
    extension: { type: String, required: true, lowercase: true },
    fileSize: { type: Number, required: true },
    
    // Per-file print settings (can override batch defaults)
    copies: { type: Number, default: 1, min: 1 },
    colorMode: { 
      type: String, 
      enum: ['black-white', 'color'], 
      default: 'black-white' 
    },
    paperSize: { 
      type: String, 
      enum: ['A4', 'A3', 'Letter', 'Legal'], 
      default: 'A4' 
    },
    printSide: { 
      type: String, 
      enum: ['single', 'double'], 
      default: 'single' 
    },
    orientation: { 
      type: String, 
      enum: ['portrait', 'landscape', 'auto'], 
      default: 'auto' 
    },
    priority: { 
      type: String, 
      enum: ['normal', 'high', 'urgent'], 
      default: 'normal' 
    },
    pages: { type: Number, default: null, min: 1 },
    instructions: { type: String, trim: true, default: '' },
    
    // Per-file status tracking (for individual file operations)
    status: { 
      type: String, 
      enum: ['new', 'pending', 'printing', 'completed', 'rejected', 'deleted', 'failed'], 
      default: 'new' 
    },
    printedBy: { type: String, default: '' },
    printerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Printer', default: null },
    printerName: { type: String, default: '' },
    printerJobId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrinterJob', default: null },
    printStartedAt: { type: Date, default: null },
    printTimeSeconds: { type: Number, default: 0 },
    rejectionReason: { type: String, default: '' },
    completedAt: { type: Date, default: null },
    deleteAt: { type: Date, default: null },
    acceptedAt: { type: Date, default: null },
    
    // Printing job tracking
    printedFiles: [{ 
      printerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Printer' },
      printerName: String,
      copies: Number,
      colorMode: String,
      paperSize: String,
      printSide: String,
      printedAt: { type: Date, default: Date.now },
      printTimeSeconds: Number,
      status: { type: String, enum: ['success', 'failed'], default: 'success' },
      errorMessage: String
    }]
  },
  { _id: true } // Each file gets its own _id for individual operations
);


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

    // Legacy field: used for single-file uploads (backward compatibility)
    // For new multi-file batches, this is null and files[] is used instead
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
    
    // New: Multi-file batch support - array of files for batch uploads
    // For backward compatibility: single-file uploads still use the
    // legacy fields below and have files: [] or undefined
    files: { type: [fileSchema], default: [] },
    
    // ================= LEGACY SINGLE-FILE FIELDS (BACKWARD COMPATIBILITY) =================
    // These fields are used for legacy single-file uploads.
    // For new multi-file batches, per-file data is in files[] array.

    originalFileName: {
      type: String,
      required: false // Not required when files[] is used
    },

    storedFileName: {
      type: String,
      required: false
    },

    filePath: {
      type: String,
      required: false
    },

    storagePath: {
      type: String,
      default: null
    },

    fileType: {
      type: String,
      required: false
    },

    mimeType: {
      type: String,
      required: false
    },

    extension: { type: String, required: false, lowercase: true },

    fileSize: {
      type: Number,
      required: false
    },


    // ================= BATCH PRINT SETTINGS (DEFAULTS FOR ALL FILES) =================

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
    // Overall batch status - derived from file statuses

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


// ================= VIRTUAL PROPERTIES =================

// Returns all files (legacy single-file or new multi-file)
printRequestSchema.virtual('allFiles').get(function() {
  if (this.files && this.files.length > 0) {
    return this.files;
  }
  // Legacy single-file fallback
  if (this.originalFileName) {
    return [{
      _id: this._id,
      fileIndex: 0,
      originalFileName: this.originalFileName,
      storedFileName: this.storedFileName,
      filePath: this.filePath,
      storagePath: this.storagePath,
      fileType: this.fileType,
      mimeType: this.mimeType,
      extension: this.extension,
      fileSize: this.fileSize,
      copies: this.copies,
      colorMode: this.colorMode,
      paperSize: this.paperSize,
      printSide: this.printSide,
      orientation: this.orientation,
      priority: this.priority,
      pages: this.pages,
      instructions: this.instructions,
      status: this.status,
      printedBy: this.printedBy,
      printerId: this.printerId,
      printerName: this.printerName,
      printerJobId: this.printerJobId,
      printStartedAt: this.printStartedAt,
      printTimeSeconds: this.printTimeSeconds,
      rejectionReason: this.rejectionReason,
      completedAt: this.completedAt,
      deleteAt: this.deleteAt,
      acceptedAt: this.acceptedAt
    }];
  }
  return [];
});

// Check if this is a multi-file batch
printRequestSchema.virtual('isBatch').get(function() {
  return this.files && this.files.length > 0;
});

// Total file count
printRequestSchema.virtual('fileCount').get(function() {
  return this.allFiles.length;
});

// Overall batch status derived from file statuses
printRequestSchema.virtual('derivedStatus').get(function() {
  const files = this.allFiles;
  if (files.length === 0) return this.status;
  
  const statuses = files.map(f => f.status);
  
  // If any file is printing, batch is printing
  if (statuses.includes('printing')) return 'printing';
  
  // If all files are completed, batch is completed
  if (statuses.every(s => s === 'completed')) return 'completed';
  
  // If all files are rejected, batch is rejected
  if (statuses.every(s => s === 'rejected')) return 'rejected';
  
  // If all files are deleted, batch is deleted
  if (statuses.every(s => s === 'deleted')) return 'deleted';
  
  // If all files are failed, batch is failed
  if (statuses.every(s => s === 'failed')) return 'failed';
  
  // If any file is pending, batch is pending
  if (statuses.includes('pending')) return 'pending';
  
  // If any file is new, batch is new
  if (statuses.includes('new')) return 'new';
  
  return 'new';
});


// ================= EXPORT MODEL =================

printRequestSchema.index({ centerId: 1, status: 1, createdAt: -1 });
printRequestSchema.index({ centerId: 1, idempotencyKey: 1 }, { unique: true });
printRequestSchema.index({ deleteAt: 1 }, { sparse: true });
// Compound index for efficient file lookups
printRequestSchema.index({ 'files.fileIndex': 1 });

module.exports = mongoose.models.CustomerUpload || mongoose.model(
  'CustomerUpload',
  printRequestSchema
);
