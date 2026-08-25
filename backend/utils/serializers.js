function serializeUpload(upload) {
  const item = upload.toObject ? upload.toObject() : upload;
  const id = String(item._id);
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