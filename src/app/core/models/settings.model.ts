export interface CenterSettings {
  centerName: string;
  centerId: string;
  timeZone: string;
  timeFormat: string;
  language: string;
  currency: string;
  dateFormat: string;
  defaultPrinter: string;
  connectionType: string;
  paperSize: string;
  defaultCopies: number;
  autoDeleteTime: string;
  allowMultipleUploads: boolean;
  newUploadRequest: boolean;
  printCompleted: boolean;
  autoDeleteAlert: boolean;
  printerOfflineAlert: boolean;
  lowPaperAlert: boolean;
  lowTonerAlert: boolean;
  preventFileDownload: boolean;
  /** Browser policy signal only; screenshots cannot be technically blocked. */
  preventScreenshot: boolean;
  sessionTimeout: number;
}
