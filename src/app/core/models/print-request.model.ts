// ================= PRINT REQUEST STATUS =================

export type PrintRequestStatus =
  | 'new'
  | 'pending'
  | 'printing'
  | 'completed'
  | 'deleted'
  | 'rejected'
  | 'failed';


// ================= PRIORITY =================

export type Priority =
  | 'normal'
  | 'high'
  | 'urgent';


// ================= PRINT REQUEST MODEL =================

// Individual file within a batch upload
export interface PrintRequestFile {
  _id: string;
  fileIndex: number;
  originalFileName: string;
  storedFileName: string;
  filePath?: string;
  storagePath?: string;
  fileType: string;
  mimeType: string;
  extension: string;
  fileSize: number;
  copies: number;
  colorMode: string;
  paperSize: string;
  printSide: string;
  orientation: string;
  priority: Priority;
  pages: number;
  instructions: string;
  status: PrintRequestStatus;
  printedBy: string;
  printerId?: string;
  printerName: string;
  printerJobId?: string;
  printStartedAt?: string;
  printTimeSeconds: number;
  rejectionReason: string;
  completedAt?: string;
  deleteAt?: string;
  acceptedAt?: string;
}

export interface PrintRequest {

  // ================= DATABASE =================

  _id: string;

  id: string;


  // ================= REQUEST INFORMATION =================

  requestId: string;

  sequenceNumber: number;

  // Customer-facing "today's number" — resets per QR code, per business day.
  tokenNumber: number;

  // Set only for multi-file batches: this file's position within the
  // batch (all files in one batch share the same tokenNumber). Null for
  // single-file uploads.
  tokenSubIndex: number | null;


  // ================= PRINT CENTER =================

  centerId: string;

  printCenterName: string;


  // ================= CUSTOMER =================

  customerName: string;

  customerMobile: string;

  customerPhone: string;


  // ================= DOCUMENT =================

  originalFileName: string;

  fileName: string;

  storedFileName?: string;

  filePath?: string;

  fileUrl?: string;

  fileData: string | null;

  fileType: string;

  mimeType: string;

  fileSize: number;


  // ================= PRINT OPTIONS =================

  copies: number;

  colorMode: string;

  paperSize: string;

  printSide: string;

  instructions: string;

  pages: number;

  priority: Priority;


  // ================= STATUS =================

  status: PrintRequestStatus;


  // ================= PRINT INFORMATION =================

  printedBy: string;

  printTimeSeconds: number;


  // ================= DATES =================

  uploadedAt: string;

  acceptedAt: string | null;

  createdAt: string;

  updatedAt: string;

  completedAt: string | null;

  deleteAt: string | null;


  // ================= MULTI-FILE BATCH SUPPORT =================

  // Array of files for multi-file batch uploads
  files?: PrintRequestFile[];

  // Total number of files in this request
  fileCount?: number;

  // Whether this is a multi-file batch
  isBatch?: boolean;

}
