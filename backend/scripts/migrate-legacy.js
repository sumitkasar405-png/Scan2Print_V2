require('dotenv').config();
const fs = require('fs/promises');
const path = require('path');
const mongoose = require('mongoose');
const connectDB = require('../config/db');
const User = require('../models/User');
const PrintCenter = require('../models/PrintCenter');
const Owner = require('../models/Owner');
const Settings = require('../models/Settings');
const Subscription = require('../models/Subscription');
const PrintRequest = require('../models/PrintRequest');
const PendingQueue = require('../models/PendingQueue');
const CompletedQueue = require('../models/CompletedQueue');
const DeleteJob = require('../models/DeleteJob');
const { getCenterForUser } = require('../services/centerService');
const { generateQrForCenter } = require('../services/qrService');
const { nextPublicId } = require('../utils/ids');
const { fileExtension, canonicalMimeType } = require('../utils/files');

const uploadsRoot = path.resolve(__dirname, '..', 'uploads');
const allowedStatuses = new Set(['new', 'pending', 'printing', 'completed', 'rejected', 'deleted', 'failed']);

async function moveLegacyFile(legacy, center) {
  if (!legacy.filePath) return { filePath: '', storedFileName: legacy.storedFileName || '' };
  const source = path.resolve(legacy.filePath);
  if (!source.startsWith(uploadsRoot) || !await fs.stat(source).then(() => true).catch(() => false)) return { filePath: source, storedFileName: legacy.storedFileName || path.basename(source) };
  const targetDirectory = path.join(uploadsRoot, center.shopId);
  const target = path.join(targetDirectory, legacy.storedFileName || path.basename(source));
  await fs.mkdir(targetDirectory, { recursive: true });
  if (source !== target) await fs.rename(source, target).catch(async (error) => { if (error.code !== 'ENOENT') throw error; });
  return { filePath: target, storedFileName: path.basename(target) };
}

async function migrateLegacyPrintRequests() {
  const collection = mongoose.connection.collection('printrequests');
  const cursor = collection.find({});
  let migrated = 0;
  while (await cursor.hasNext()) {
    const legacy = await cursor.next();
    if (await PrintRequest.exists({ _id: legacy._id })) continue;
    const owner = await User.findById(legacy.centerId);
    if (!owner) { console.warn(`Skipping ${legacy._id}: owner ${legacy.centerId} not found.`); continue; }
    const center = await getCenterForUser(owner);
    const generated = legacy.requestId ? { sequence: legacy.sequenceNumber || 0, value: legacy.requestId } : await nextPublicId('request', 'REQ');
    const files = await moveLegacyFile(legacy, center);
    const status = allowedStatuses.has(legacy.status) ? legacy.status : 'new';
    const upload = await PrintRequest.create({
      _id: legacy._id, centerId: center._id, shopId: center.shopId, requestId: generated.value, sequenceNumber: generated.sequence || 0,
      customerName: legacy.customerName || 'Scan2Print Customer', customerMobile: legacy.customerMobile || '',
      originalFileName: legacy.originalFileName, storedFileName: files.storedFileName, filePath: files.filePath,
      fileType: legacy.fileType || 'application/octet-stream', mimeType: legacy.mimeType || legacy.fileType || 'application/octet-stream', extension: fileExtension(legacy.originalFileName), fileSize: legacy.fileSize || 0,
      copies: legacy.copies || 1, colorMode: legacy.colorMode === 'color' ? 'color' : 'black-white', paperSize: ['A4', 'A3', 'Letter', 'Legal'].includes(legacy.paperSize) ? legacy.paperSize : 'A4',
      printSide: legacy.printSide === 'double' ? 'double' : 'single', instructions: legacy.instructions || '', status,
      acceptedAt: legacy.acceptedAt || null, completedAt: legacy.completedAt || null, deleteAt: legacy.deleteAt || null, createdAt: legacy.createdAt, updatedAt: legacy.updatedAt,
    });
    if (status === 'pending') await PendingQueue.create({ centerId: center._id, uploadId: upload._id, sequenceNumber: upload.sequenceNumber, priority: upload.priority, acceptedBy: owner._id, acceptedAt: upload.acceptedAt || upload.createdAt });
    if (status === 'completed' && upload.completedAt && upload.deleteAt) {
      await CompletedQueue.create({ centerId: center._id, uploadId: upload._id, printedBy: owner._id, pages: upload.pages, copies: upload.copies, printedAt: upload.completedAt, deleteAt: upload.deleteAt });
      if (upload.deleteAt > new Date()) await DeleteJob.create({ centerId: center._id, uploadId: upload._id, runAt: upload.deleteAt });
    }
    migrated += 1;
  }
  return migrated;
}

async function backfillCurrentUploads() {
  const cursor = PrintRequest.find({
    $or: [
      { shopId: { $exists: false } },
      { shopId: '' },
      { mimeType: { $exists: false } },
      { mimeType: '' },
    ],
  }).cursor();
  let updated = 0;
  for await (const upload of cursor) {
    const center = await PrintCenter.findById(upload.centerId);
    if (!center) {
      console.warn(`Skipping ${upload._id}: print center ${upload.centerId} not found.`);
      continue;
    }
    const extension = upload.extension || fileExtension(upload.originalFileName);
    upload.shopId = center.shopId;
    upload.extension = extension;
    upload.mimeType = upload.mimeType || upload.fileType || canonicalMimeType(extension);
    upload.fileType = upload.fileType || upload.mimeType;
    await upload.save();
    updated += 1;
  }
  return updated;
}

async function migrateCenters() {
  const owners = await User.find({});
  for (const owner of owners) {
    const center = await getCenterForUser(owner);
    let subscription = await Subscription.findOne({ centerId: center._id }).sort({ createdAt: 1 });
    if (!subscription) {
      subscription = await Subscription.create({
        centerId: center._id,
        plan: 'trial',
        status: 'trial',
        startsAt: owner.createdAt || new Date(),
        expiresAt: new Date(Date.now() + 14 * 24 * 60 * 60 * 1000),
        limits: { uploadBytes: Number(process.env.MAX_UPLOAD_BYTES || 25 * 1024 * 1024) },
      });
    }
    await Promise.all([
      Owner.findOneAndUpdate(
        { userId: owner._id },
        {
          $set: {
            ownerName: owner.fullName,
            shopName: center.name,
            email: owner.email,
            passwordHash: owner.password,
            phone: owner.mobile || '',
            address: owner.address || '',
            subscriptionId: subscription._id,
            status: owner.active === false ? 'suspended' : 'active',
          },
        },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      ),
      Settings.findOneAndUpdate(
        { centerId: center._id },
        { $setOnInsert: { centerId: center._id, autoDeleteMinutes: 5, general: { timeZone: 'Asia/Kolkata' } } },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      ),
      PrintCenter.updateOne({ _id: center._id }, { $set: { subscriptionId: subscription._id } }),
    ]);
    if (!center.qrId) await generateQrForCenter(center);
  }
}

async function run() {
  await connectDB();
  await migrateCenters();
  const backfilled = await backfillCurrentUploads();
  const migrated = await migrateLegacyPrintRequests();
  console.log(`Legacy migration complete: ${migrated} customer upload(s) migrated; ${backfilled} current upload(s) backfilled.`);
  await mongoose.disconnect();
}

run().catch(async (error) => { console.error('Legacy migration failed:', error); await mongoose.disconnect(); process.exit(1); });
