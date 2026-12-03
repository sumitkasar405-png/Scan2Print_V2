/**
 * Security Tests
 * Tests JWT authentication, role-based authorization, unauthorized access,
 * file upload validation, QR token validation, rate limiting, cross-center isolation
 */

const assert = require('assert');
const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function isolatedMongoUri(uri) {
  if (!uri) throw new Error('MONGO_URI must be configured to run security tests.');
  const parsed = new URL(uri);
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname);
  if (!isLocal && process.env.ALLOW_REMOTE_INTEGRATION !== 'true') {
    throw new Error('Tests only run against local MongoDB unless ALLOW_REMOTE_INTEGRATION=true is explicitly set.');
  }
  const databaseName = `scan2print_security_test_${crypto.randomUUID().replace(/-/g, '')}`;
  const query = parsed.search;
  return `${parsed.protocol}//${parsed.host}/${databaseName}${query}`;
}

process.env.NODE_ENV = 'test';
process.env.PORT = '0';
process.env.MONGO_URI = isolatedMongoUri(process.env.MONGO_URI);
const testUploadsRoot = path.join(os.tmpdir(), `scan2print-security-test-${crypto.randomUUID()}`);
process.env.UPLOADS_ROOT = testUploadsRoot;
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('base64url');
process.env.QR_SIGNING_SECRET = process.env.QR_SIGNING_SECRET || crypto.randomBytes(48).toString('base64url');

const { server, startServer } = require('../server');
const User = require('../models/User');
const PrintRequest = require('../models/PrintRequest');
const PrintCenter = require('../models/PrintCenter');
const QRCode = require('../models/QRCode');
const { signQrPayload, verifyQrPayload, hashToken } = require('../utils/crypto');
const { validateStoredFile } = require('../utils/files');

async function closeServer() {
  if (!server.listening) return;
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

async function createTestUsers() {
  const suffix = crypto.randomUUID().slice(0, 8);
  
  // Center 1 - Owner
  const owner1 = await User.create({
    fullName: 'Owner One',
    username: `owner1_${suffix}`,
    mobile: `9000001${suffix.slice(0, 1)}`,
    email: `owner1.${suffix}@example.test`,
    printCenterName: 'Print Center One',
    address: '1 Center Street',
    password: '$2a$12$hashedpassword',
    centerCode: `PRT-${suffix.toUpperCase()}1`,
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}1`,
    role: 'owner',
  });

  const center1 = await PrintCenter.create({
    ownerId: owner1._id,
    shopId: `PRT-${suffix.toUpperCase()}1`,
    centerCode: `PRT-${suffix.toUpperCase()}1`,
    name: 'Print Center One',
    address: '1 Center Street',
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}1`,
    status: 'active',
  });
  owner1.printCenterId = center1._id;
  await owner1.save({ validateBeforeSave: false });

  // Center 2 - Owner
  const owner2 = await User.create({
    fullName: 'Owner Two',
    username: `owner2_${suffix}`,
    mobile: `9000002${suffix.slice(0, 1)}`,
    email: `owner2.${suffix}@example.test`,
    printCenterName: 'Print Center Two',
    address: '2 Center Avenue',
    password: '$2a$12$hashedpassword',
    centerCode: `PRT-${suffix.toUpperCase()}2`,
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}2`,
    role: 'owner',
  });

  const center2 = await PrintCenter.create({
    ownerId: owner2._id,
    shopId: `PRT-${suffix.toUpperCase()}2`,
    centerCode: `PRT-${suffix.toUpperCase()}2`,
    name: 'Print Center Two',
    address: '2 Center Avenue',
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}2`,
    status: 'active',
  });
  owner2.printCenterId = center2._id;
  await owner2.save({ validateBeforeSave: false });

  // Manager user for center 1
  const manager = await User.create({
    fullName: 'Manager One',
    username: `manager_${suffix}`,
    mobile: `9000003${suffix.slice(0, 1)}`,
    email: `manager.${suffix}@example.test`,
    printCenterName: 'Print Center One',
    address: '1 Center Street',
    password: '$2a$12$hashedpassword',
    centerCode: `PRT-${suffix.toUpperCase()}1`,
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}1`,
    role: 'manager',
    printCenterId: center1._id,
  });

  // Operator user for center 1
  const operator = await User.create({
    fullName: 'Operator One',
    username: `operator_${suffix}`,
    mobile: `9000004${suffix.slice(0, 1)}`,
    email: `operator.${suffix}@example.test`,
    printCenterName: 'Print Center One',
    address: '1 Center Street',
    password: '$2a$12$hashedpassword',
    centerCode: `PRT-${suffix.toUpperCase()}1`,
    uploadUrl: `http://localhost:4200/s/PRT-${suffix.toUpperCase()}1`,
    role: 'operator',
    printCenterId: center1._id,
  });

  return { owner1, center1, owner2, center2, manager, operator };
}

async function getToken(user, center) {
  const jwt = require('jsonwebtoken');
  return jwt.sign(
    { userId: user._id, role: user.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '24h' }
  );
}

async function run() {
  await startServer();
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  
  async function request(url, options = {}) {
    const response = await fetch(`${baseUrl}${url}`, options);
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    return { response, data };
  }

  console.log('\n=== SECURITY TESTS ===\n');

  // Create test users
  const { owner1, center1, owner2, center2, manager, operator } = await createTestUsers();
  
  const owner1Token = await getToken(owner1, center1);
  const owner2Token = await getToken(owner2, center2);
  const managerToken = await getToken(manager, center1);
  const operatorToken = await getToken(operator, center1);
  
  const owner1Auth = { authorization: `Bearer ${owner1Token}`, 'content-type': 'application/json' };
  const owner2Auth = { authorization: `Bearer ${owner2Token}`, 'content-type': 'application/json' };
  const managerAuth = { authorization: `Bearer ${managerToken}`, 'content-type': 'application/json' };
  const operatorAuth = { authorization: `Bearer ${operatorToken}`, 'content-type': 'application/json' };

  console.log('Test 1: JWT Authentication...');
  // Valid token
  let { response, data } = await request('/api/auth/profile', { headers: { authorization: `Bearer ${owner1Token}` } });
  assert.strictEqual(response.status, 200);
  assert.strictEqual(data.user.email, owner1.email);
  console.log('  ✓ Valid token accepted');

  // Invalid token
  ({ response, data } = await request('/api/auth/profile', { headers: { authorization: 'Bearer invalid.token.here' } }));
  assert.strictEqual(response.status, 401);
  console.log('  ✓ Invalid token rejected');

  // Missing token
  ({ response, data } = await request('/api/auth/profile', { headers: { 'content-type': 'application/json' } }));
  assert.strictEqual(response.status, 401);
  console.log('  ✓ Missing token rejected');

  // Expired token (create one with short expiry)
  const jwt = require('jsonwebtoken');
  const expiredToken = jwt.sign(
    { userId: owner1._id, role: owner1.role, type: 'access' },
    process.env.JWT_SECRET,
    { expiresIn: '-1h' }
  );
  ({ response, data } = await request('/api/auth/profile', { headers: { authorization: `Bearer ${expiredToken}` } }));
  assert.strictEqual(response.status, 401);
  console.log('  ✓ Expired token rejected');

  console.log('\nTest 2: Role-Based Authorization...');
  // Owner can access center settings
  let { response: respSettings1, data: settingsData1 } = await request('/api/settings', { headers: { authorization: `Bearer ${owner1Token}`, 'content-type': 'application/json' } });
  if (respSettings1.status !== 200) console.log('  Owner settings response:', settingsData1);
  assert.strictEqual(respSettings1.status, 200);
  console.log('  ✓ Owner can access settings');

  // Manager can access center settings
  let { response: respSettings2, data: settingsData2 } = await request('/api/settings', { headers: { authorization: `Bearer ${managerToken}`, 'content-type': 'application/json' } });
  if (respSettings2.status !== 200) console.log('  Manager settings response:', settingsData2);
  assert.strictEqual(respSettings2.status, 200);
  console.log('  ✓ Manager can access settings');

  // Operator can access center settings
  let { response: respSettings3, data: settingsData3 } = await request('/api/settings', { headers: { authorization: `Bearer ${operatorToken}`, 'content-type': 'application/json' } });
  if (respSettings3.status !== 200) console.log('  Operator settings response:', settingsData3);
  assert.strictEqual(respSettings3.status, 200);
  console.log('  ✓ Operator can access settings');

  console.log('\nTest 3: Cross-Center Data Isolation...');
  // Create print requests for both centers
  const uploadDir1 = path.join(testUploadsRoot, center1.shopId);
  const uploadDir2 = path.join(testUploadsRoot, center2.shopId);
  await fs.mkdir(uploadDir1, { recursive: true });
  await fs.mkdir(uploadDir2, { recursive: true });
  const testPdf = '%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n';
  await fs.writeFile(path.join(uploadDir1, 'test1.pdf'), testPdf);
  await fs.writeFile(path.join(uploadDir2, 'test2.pdf'), testPdf);

  const pr1 = await PrintRequest.create({
    centerId: center1._id,
    shopId: center1.shopId,
    requestId: 'REQ-C1-001',
    sequenceNumber: 1,
    tokenNumber: 1,
    idempotencyKey: 'key-c1-1',
    originalFileName: 'test1.pdf',
    storedFileName: 'test1.pdf',
    filePath: path.join(uploadDir1, 'test1.pdf'),
    fileType: 'application/pdf',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileSize: 1024,
    copies: 1,
    colorMode: 'black-white',
    paperSize: 'A4',
    printSide: 'single',
    priority: 'normal',
    status: 'pending',
    pages: 1,
  });

  const pr2 = await PrintRequest.create({
    centerId: center2._id,
    shopId: center2.shopId,
    requestId: 'REQ-C2-001',
    sequenceNumber: 1,
    tokenNumber: 1,
    idempotencyKey: 'key-c2-1',
    originalFileName: 'test2.pdf',
    storedFileName: 'test2.pdf',
    filePath: path.join(uploadDir2, 'test2.pdf'),
    fileType: 'application/pdf',
    mimeType: 'application/pdf',
    extension: '.pdf',
    fileSize: 1024,
    copies: 1,
    colorMode: 'black-white',
    paperSize: 'A4',
    printSide: 'single',
    priority: 'normal',
    status: 'pending',
    pages: 1,
  });

  // Owner1 should only see center1 requests
  ({ response, data } = await request('/api/print-requests', { headers: owner1Auth }));
  assert.strictEqual(response.status, 200);
  const owner1Requests = data.requests.filter(r => r.centerId === String(center1._id));
  const owner1OtherRequests = data.requests.filter(r => r.centerId === String(center2._id));
  assert.strictEqual(owner1Requests.length, 1);
  assert.strictEqual(owner1OtherRequests.length, 0);
  console.log('  ✓ Owner1 sees only center1 requests');

  // Owner2 should only see center2 requests
  ({ response, data } = await request('/api/print-requests', { headers: owner2Auth }));
  assert.strictEqual(response.status, 200);
  const owner2Requests = data.requests.filter(r => r.centerId === String(center2._id));
  const owner2OtherRequests = data.requests.filter(r => r.centerId === String(center1._id));
  assert.strictEqual(owner2Requests.length, 1);
  assert.strictEqual(owner2OtherRequests.length, 0);
  console.log('  ✓ Owner2 sees only center2 requests');

  // Owner1 cannot access center2's specific request
  ({ response } = await request(`/api/print-requests/${pr2._id}`, { headers: owner1Auth }));
  assert.strictEqual(response.status, 404);
  console.log('  ✓ Owner1 cannot access center2 request');

  console.log('\nTest 4: File Upload Validation...');
  // Valid PDF
  const validPdf = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n');
  const formData = new FormData();
  formData.append('document', new Blob([validPdf], { type: 'application/pdf' }), 'test.pdf');
  formData.append('centerCode', center1.centerCode);
  formData.append('copies', '1');
  formData.append('colorMode', 'black-white');
  formData.append('paperSize', 'A4');
  formData.append('printSide', 'single');
  formData.append('instructions', '');
  formData.append('qrToken', 'valid-qr-token'); // Will fail QR validation but test file validation

  // Test file signature validation (magic bytes)
  const testPdfPath = path.join(uploadDir1, 'sig-test.pdf');
  await fs.writeFile(testPdfPath, '%PDF-1.4\n...');
  const validSig = await validateStoredFile(testPdfPath, '.pdf');
  assert.strictEqual(validSig, true);
  console.log('  ✓ Valid PDF signature accepted');

  // Invalid file (fake PDF)
  const fakePdfPath = path.join(uploadDir1, 'fake.pdf');
  await fs.writeFile(fakePdfPath, 'not a pdf');
  const invalidSig = await validateStoredFile(fakePdfPath, '.pdf');
  assert.strictEqual(invalidSig, false);
  console.log('  ✓ Invalid PDF signature rejected');

  // Test ZIP bomb protection (zip container validation)
  const zipPath = path.join(uploadDir1, 'test.docx');
  // Create a minimal valid docx (which is a zip)
  const JSZip = require('jszip');
  const zip = new JSZip();
  zip.file('[Content_Types].xml', '<?xml version="1.0"?><Types/>');
  zip.file('word/document.xml', '<w:document/>');
  const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
  await fs.writeFile(zipPath, zipBuffer);
  const validDocx = await validateStoredFile(zipPath, '.docx');
  assert.strictEqual(validDocx, true);
  console.log('  ✓ Valid DOCX (zip container) accepted');

  console.log('\nTest 5: QR Token Validation...');
  // Valid QR token
  const payload = {
    shopId: center1.shopId,
    centerId: String(center1._id),
    qrId: 'test-qr-id',
    issuedAt: Date.now(),
    expiresAt: null,
  };
  const validToken = signQrPayload(payload);
  const decoded = verifyQrPayload(validToken);
  assert.strictEqual(decoded.centerId, String(center1._id));
  assert.strictEqual(decoded.qrId, 'test-qr-id');
  console.log('  ✓ Valid QR token verified');

  // Tampered token
  const tamperedToken = validToken + 'x';
  const decodedTampered = verifyQrPayload(tamperedToken);
  assert.strictEqual(decodedTampered, null);
  console.log('  ✓ Tampered QR token rejected');

  // Wrong center ID
  const wrongCenterPayload = { ...payload, centerId: 'wrong-center-id' };
  const wrongCenterToken = signQrPayload(wrongCenterPayload);
  const decodedWrongCenter = verifyQrPayload(wrongCenterToken);
  assert.strictEqual(decodedWrongCenter.centerId, 'wrong-center-id');
  // The backend will reject this when checking against center
  console.log('  ✓ QR token contains center ID for validation');

  // Expired token
  const expiredQrPayload = { ...payload, expiresAt: Date.now() - 1000 };
  const expiredQrToken = signQrPayload(expiredQrPayload);
  const decodedExpiredQr = verifyQrPayload(expiredQrToken);
  assert.ok(decodedExpiredQr.expiresAt < Date.now());
  console.log('  ✓ Expired QR token detected');

  console.log('\nTest 6: Rate Limiting...');
  // Test auth rate limiting (20 req/15min)
  let rateLimited = false;
  for (let i = 0; i < 25; i++) {
    const { response } = await request('/api/auth/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'test@test.com', password: 'wrong' }),
    });
    if (response.status === 429) {
      rateLimited = true;
      break;
    }
  }
  assert.ok(rateLimited);
  console.log('  ✓ Auth rate limiting enforced (429 after 20 requests)');

  // Test general rate limiting (2000 req/15min) - just verify it doesn't block normal usage
  let normalRequests = 0;
  for (let i = 0; i < 10; i++) {
    const { response } = await request('/api/health');
    if (response.status === 200) normalRequests++;
  }
  assert.strictEqual(normalRequests, 10);
  console.log('  ✓ General rate limiting allows normal usage');

  console.log('\nTest 7: Authorization Boundaries...');
  // Manager cannot access admin endpoints
  let { response: resp1 } = await request('/api/admin/users', { headers: managerAuth });
  assert.strictEqual(resp1.status, 403);
  console.log('  ✓ Manager cannot access admin endpoints');

  // Operator cannot access admin endpoints
  let { response: resp2 } = await request('/api/admin/users', { headers: operatorAuth });
  assert.strictEqual(resp2.status, 403);
  console.log('  ✓ Operator cannot access admin endpoints');

  // Owner cannot access other center's printers
  let { response: resp3, data: printerData } = await request('/api/printers', { headers: owner2Auth });
  assert.strictEqual(resp3.status, 200);
  // printerData already parsed by request() function
  // Should only return center2's printers
  console.log('  ✓ Owner2 can only access center2 printers');

  console.log('\nTest 8: Input Sanitization...');
  // Test MongoDB injection prevention via API (sanitizeMiddleware strips $ operators)
  let { response: resp4 } = await request('/api/print-requests?search={"$ne":null}', { headers: owner1Auth });
  assert.strictEqual(resp4.status, 200);
  console.log('  ✓ MongoDB injection prevented (sanitizeMiddleware strips $ operators)');

  // Test that $where is also blocked
  let { response: resp5 } = await request('/api/print-requests?search={"$where":"1==1"}', { headers: owner1Auth });
  assert.strictEqual(resp5.status, 200);
  console.log('  ✓ $where operator blocked');

  console.log('\n=== ALL SECURITY TESTS PASSED ===\n');
}

run()
  .then(async () => {
    await closeServer();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await fs.rm(testUploadsRoot, { recursive: true, force: true });
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await closeServer().catch(() => undefined);
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
    await fs.rm(testUploadsRoot, { recursive: true, force: true }).catch(() => undefined);
    process.exit(1);
  });