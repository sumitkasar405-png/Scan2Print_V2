const fs = require('fs/promises');
const path = require('path');

const allowedExtensions = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg',
]);
const allowedMimeTypes = new Set([
  'application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'image/png', 'image/jpeg',
]);

const browserGenericMimeTypes = new Set(['', 'application/octet-stream', 'binary/octet-stream']);

const mimeByExtension = Object.freeze({
  '.pdf': 'application/pdf',
  '.doc': 'application/msword',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
});

const compoundDocumentExtensions = new Set(['.doc', '.ppt', '.xls']);
const zipContainerExtensions = new Set(['.docx', '.pptx', '.xlsx']);
const printableExtensions = new Set(['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.png', '.jpg', '.jpeg']);

function fileExtension(name) {
  return path.extname(name || '').toLowerCase();
}

function sanitizeOriginalFileName(name) {
  const baseName = path.basename(String(name || '').replace(/\\/g, '/')).normalize('NFKC');
  const sanitized = baseName
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
    .replace(/\s+/g, ' ')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 180);
  return sanitized || 'document';
}

function hasAcceptedBrowserMimeType(mimeType) {
  const normalized = String(mimeType || '').toLowerCase();
  return allowedMimeTypes.has(normalized) || browserGenericMimeTypes.has(normalized);
}

function isAllowedFile(file) {
  return Boolean(file) && allowedExtensions.has(fileExtension(file.originalname)) && allowedMimeTypes.has(file.mimetype);
}

function canonicalMimeType(extension) {
  return mimeByExtension[extension] || 'application/octet-stream';
}

function isPrintableFile(extension) {
  return printableExtensions.has(extension);
}

/**
 * Multer's MIME type comes from the client and is not a security boundary.
 * Validate the file signature after it reaches the private temporary folder
 * before moving it into a shop's upload directory.
 */
async function validateStoredFile(filePath, extension) {
  const handle = await fs.open(filePath, 'r');
  let header;
  try {
    header = Buffer.alloc(512);
    const { bytesRead } = await handle.read(header, 0, header.length, 0);
    header = header.subarray(0, bytesRead);
  } finally {
    await handle.close();
  }

  if (!header.length) return false;
  const hasPrefix = (bytes) => header.length >= bytes.length && header.subarray(0, bytes.length).equals(Buffer.from(bytes));
  if (extension === '.pdf') return header.subarray(0, Math.min(header.length, 1024)).includes(Buffer.from('%PDF-'));
  if (extension === '.png') return hasPrefix([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (extension === '.jpg' || extension === '.jpeg') return hasPrefix([0xff, 0xd8, 0xff]);
  if (compoundDocumentExtensions.has(extension)) return hasPrefix([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  if (zipContainerExtensions.has(extension)) {
    const zipSignature = hasPrefix([0x50, 0x4b, 0x03, 0x04]) || hasPrefix([0x50, 0x4b, 0x05, 0x06]);
    return zipSignature && validateZipContainer(filePath, extension);
  }
  if (extension === '.txt') return !header.includes(0);
  return false;
}

/**
 * Office documents and ZIP files are archive containers. Inspect their
 * central directory before retaining them so a tiny compressed archive cannot
 * consume unbounded disk or memory in a downstream print/preview tool.
 */
async function validateZipContainer(filePath, extension = '.docx') {
  const maximumEntries = Number(process.env.MAX_ARCHIVE_ENTRIES || 2_000);
  const maximumUncompressedBytes = Number(process.env.MAX_ARCHIVE_UNCOMPRESSED_BYTES || 250 * 1024 * 1024);
  const maximumExpansionRatio = Number(process.env.MAX_ARCHIVE_EXPANSION_RATIO || 100);
  const stats = await fs.stat(filePath);
  const tailLength = Math.min(stats.size, 65_557);
  const handle = await fs.open(filePath, 'r');
  try {
    const tail = Buffer.alloc(tailLength);
    await handle.read(tail, 0, tailLength, stats.size - tailLength);
    const signature = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
    const eocdOffset = tail.lastIndexOf(signature);
    if (eocdOffset < 0 || eocdOffset + 22 > tail.length) return false;

    const entries = tail.readUInt16LE(eocdOffset + 10);
    const directorySize = tail.readUInt32LE(eocdOffset + 12);
    const directoryOffset = tail.readUInt32LE(eocdOffset + 16);
    // ZIP64 values require a separate locator; reject them rather than trying
    // to parse an unbounded archive during a public upload.
    if (entries === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff) return false;
    if (entries > maximumEntries || directorySize > 8 * 1024 * 1024 || directoryOffset + directorySize > stats.size) return false;

    const directory = Buffer.alloc(directorySize);
    await handle.read(directory, 0, directorySize, directoryOffset);
    let offset = 0;
    let countedEntries = 0;
    let compressedBytes = 0;
    let uncompressedBytes = 0;
    let hasContentTypes = false;
    let hasRequiredOfficeDocument = false;
    while (offset < directory.length) {
      if (offset + 46 > directory.length || directory.readUInt32LE(offset) !== 0x02014b50) return false;
      const compressed = directory.readUInt32LE(offset + 20);
      const uncompressed = directory.readUInt32LE(offset + 24);
      const nameLength = directory.readUInt16LE(offset + 28);
      const extraLength = directory.readUInt16LE(offset + 30);
      const commentLength = directory.readUInt16LE(offset + 32);
      const entryLength = 46 + nameLength + extraLength + commentLength;
      if (offset + entryLength > directory.length) return false;
      const entryName = directory.subarray(offset + 46, offset + 46 + nameLength).toString('utf8');
      // Reject archive paths that could escape an extraction directory in a
      // downstream printer/preview tool. Zip entries always use '/'.
      if (!entryName || entryName.startsWith('/') || entryName.includes('\\') || entryName.split('/').includes('..')) return false;
      if (entryName === '[Content_Types].xml') hasContentTypes = true;
      if (extension === '.docx' && entryName === 'word/document.xml') hasRequiredOfficeDocument = true;
      if (extension === '.pptx' && entryName === 'ppt/presentation.xml') hasRequiredOfficeDocument = true;
      if (extension === '.xlsx' && entryName === 'xl/workbook.xml') hasRequiredOfficeDocument = true;
      countedEntries += 1;
      compressedBytes += compressed;
      uncompressedBytes += uncompressed;
      if (countedEntries > maximumEntries || uncompressedBytes > maximumUncompressedBytes) return false;
      offset += entryLength;
    }
    if (countedEntries !== entries) return false;
    if (uncompressedBytes > Math.max(1, compressedBytes) * maximumExpansionRatio) return false;
    return hasContentTypes && hasRequiredOfficeDocument;
  } finally {
    await handle.close();
  }
}

async function removeFile(filePath) {
  if (!filePath) return;
  try { await fs.unlink(filePath); } catch (error) { if (error.code !== 'ENOENT') throw error; }
}

async function moveUploadedFile(file, targetDirectory) {
  await fs.mkdir(targetDirectory, { recursive: true });
  const targetPath = path.join(targetDirectory, file.filename);
  await fs.rename(file.path, targetPath);
  return targetPath;
}

async function inspectPageCount(filePath, extension) {
  if (extension !== '.pdf') return null;
  const source = await fs.readFile(filePath, 'latin1');
  const count = (source.match(/\/Type\s*\/Page\b/g) || []).length;
  return count || null;
}

module.exports = {
  allowedExtensions,
  allowedMimeTypes,
  fileExtension,
  sanitizeOriginalFileName,
  hasAcceptedBrowserMimeType,
  isAllowedFile,
  canonicalMimeType,
  isPrintableFile,
  validateStoredFile,
  validateZipContainer,
  removeFile,
  moveUploadedFile,
  inspectPageCount,
};
