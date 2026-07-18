// ==================================================
// PRINT CENTER MODEL
// ==================================================

export interface PrintCenter {

  // ================= IDS =================

  _id?: string;

  id?: string;


  // ================= CENTER CODE =================

  centerCode:
    string;


  // ================= CENTER INFORMATION =================

  centerName?:
    string;

  printCenterName?:
    string;

  address?:
    string;


  // ================= ACCOUNT =================

  ownerName?:
    string;

  email?:
    string;

  mobile?:
    string;

  phone?:
    string;

  password?:
    string;


  // ================= QR =================

  qrCodeValue?:
    string;

  active?:
    boolean;


  // ================= DATES =================

  createdAt?:
    string | Date;

  updatedAt?:
    string | Date;

}