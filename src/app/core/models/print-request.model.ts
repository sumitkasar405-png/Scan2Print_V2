// ================= PRINT REQUEST STATUS =================

export type PrintRequestStatus =
  | 'new'
  | 'pending'
  | 'printing'
  | 'completed'
  | 'deleted';


// ================= PRIORITY =================

export type Priority =
  | 'normal'
  | 'high'
  | 'urgent';


// ================= PRINT REQUEST MODEL =================

export interface PrintRequest {

  // ================= DATABASE =================

  _id: string;

  id: string;


  // ================= REQUEST INFORMATION =================

  requestId: string;

  sequenceNumber: number;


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

}