function serializeUpload(upload) {
  const item = upload.toObject ? upload.toObject() : upload;
  const id = String(item._id);
  
  // Serialize files array for multi-file batches
  const files = (item.files || []).map((file, index) => ({
    _id: String(file._id),
    fileIndex: index,
    originalFileName: file.originalFileName,
    storedFileName: file.storedFileName,
    filePath: file.filePath,
    storagePath: file.storagePath,
    fileType: file.fileType,
    mimeType: file.mimeType,
    extension: file.extension,
    fileSize: file.fileSize,
    copies: file.copies,
    colorMode: file.colorMode,
    paperSize: file.paperSize,
    printSide: file.printSide,
    orientation: file.orientation,
    priority: file.priority,
    pages: file.pages,
    instructions: file.instructions,
    status: file.status,
    printedBy: file.printedBy,
    printerId: file.printerId ? String(file.printerId) : null,
    printerName: file.printerName,
    printerJobId: file.printerJobId ? String(file.printerJobId) : null,
    printStartedAt: file.printStartedAt,
    printTimeSeconds: file.printTimeSeconds,
    rejectionReason: file.rejectionReason,
    completedAt: file.completedAt,
    deleteAt: file.deleteAt,
    acceptedAt: file.acceptedAt,
  }));
  
  return {
    ...item,
    _id: id,
    id,
    centerId: String(item.centerId?._id || item.centerId?.id || item.centerId || ''),
    fileName: item.originalFileName,
    mimeType: item.fileType,
    customerPhone: item.customerMobile || '',
    uploadedAt: item.uploadedAt || item.createdAt,
    pages: item.pages ?? 0,
    acceptedAt: item.acceptedAt || null,
    completedAt: item.completedAt || null,
    deleteAt: item.deleteAt || null,
    printedBy: item.printedBy || '',
    printTimeSeconds: item.printTimeSeconds || 0,
    fileData: null,
    filePath: undefined,
    storedFileName: undefined,
    // New fields for multi-file support
    files: files,
    fileCount: files.length,
    isBatch: files.length > 1,
  };
}

function serializeCenter(center, owner) {
  const ownerName = owner?.fullName || center.ownerName || '';
  return {
    id: String(center._id), _id: String(center._id), fullName: ownerName, ownerName,
    username: owner?.username || '', mobile: owner?.mobile || '', email: owner?.email || '',
    printCenterName: center.name, centerName: center.name, address: center.address || '',
    centerCode: center.centerCode, shopId: center.shopId, uploadUrl: center.uploadUrl,
    qrCode: center.qrCodeImage || '', qrCodeValue: center.uploadUrl, active: center.status === 'active',
    createdAt: center.createdAt, updatedAt: center.updatedAt,
  };
}

function serializePublicCenter(center) {
  return {
    printCenterName: center.name,
    address: center.address || '',
    centerCode: center.centerCode,
    // A logo is optional and never exposes a filesystem path or owner data.
    logo: center.logo || '',
  };
}

module.exports = { serializeUpload, serializeCenter, serializePublicCenter };