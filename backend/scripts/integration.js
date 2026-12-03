const assert = require('assert');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const mongoose = require('mongoose');

require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });

function isolatedMongoUri(uri) {
  if (!uri) throw new Error('MONGO_URI must be configured to run integration checks.');
  const parsed = new URL(uri);
  const isLocal = ['127.0.0.1', 'localhost', '::1'].includes(parsed.hostname);
  if (!isLocal && process.env.ALLOW_REMOTE_INTEGRATION !== 'true') {
    throw new Error('Integration checks only run against local MongoDB unless ALLOW_REMOTE_INTEGRATION=true is explicitly set.');
  }
  const databaseName = `scan2print_integration_${crypto.randomUUID().replace(/-/g, '')}`;
  const query = parsed.search;
  return `${parsed.protocol}//${parsed.host}/${databaseName}${query}`;
}

process.env.NODE_ENV = 'test';
process.env.PORT = '0';
process.env.MONGO_URI = isolatedMongoUri(process.env.MONGO_URI);
const integrationUploadsRoot = path.join(os.tmpdir(), `scan2print-integration-uploads-${crypto.randomUUID()}`);
process.env.UPLOADS_ROOT = integrationUploadsRoot;
process.env.JWT_SECRET = process.env.JWT_SECRET || crypto.randomBytes(48).toString('base64url');
process.env.QR_SIGNING_SECRET = process.env.QR_SIGNING_SECRET || crypto.randomBytes(48).toString('base64url');

const { server, startServer } = require('../server');
const PrintRequest = require('../models/PrintRequest');
const DeleteJob = require('../models/DeleteJob');
const { processDueDeleteJobs } = require('../services/cleanupService');

async function closeServer() {
  if (!server.listening) return;
  await new Promise((resolve, reject) => server.close((error) => (error ? reject(error) : resolve())));
}

async function run() {
  await startServer();
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  const suffix = crypto.randomUUID().slice(0, 12);

  async function request(url, options = {}) {
    const response = await fetch(`${baseUrl}${url}`, options);
    const text = await response.text();
    const data = text ? JSON.parse(text) : null;
    return { response, data };
  }

  const registration = await request('/api/auth/register', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Integration Owner',
      username: `owner_${suffix}`,
      mobile: `900${suffix.replace(/\D/g, '').padEnd(7, '1').slice(0, 7)}`,
      email: `owner.${suffix}@example.test`,
      printCenterName: 'Integration Print Center',
      address: '1 Test Street, Test City',
      password: 'IntegrationPass!123',
    }),
  });
  assert.strictEqual(registration.response.status, 201);
  assert.strictEqual(registration.data.success, true);
  assert.ok(registration.data.qr.url);
  assert.ok(registration.data.qr.image.startsWith('data:image/png;base64,'));
  const qrUrl = new URL(registration.data.qr.url);
  const qrToken = qrUrl.searchParams.get('qr');
  assert.ok(qrToken, 'Registration must issue a signed permanent QR token.');

  const login = await request('/api/auth/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: `owner.${suffix}@example.test`, password: 'IntegrationPass!123', rememberMe: true }),
  });
  assert.strictEqual(login.response.status, 200);
  assert.ok(login.data.token);
  const authorization = { authorization: `Bearer ${login.data.token}` };

  const profile = await request('/api/auth/profile', { headers: authorization });
  assert.strictEqual(profile.response.status, 200);
  assert.strictEqual(profile.data.user.centerCode, registration.data.user.centerCode);

  const publicWithoutQr = await request(`/api/public/centers/${encodeURIComponent(registration.data.user.centerCode)}`);
  assert.strictEqual(publicWithoutQr.response.status, 403);

  const publicCenter = await request(`/api/public/centers/${encodeURIComponent(registration.data.user.centerCode)}?qr=${encodeURIComponent(qrToken)}`);
  assert.strictEqual(publicCenter.response.status, 200);
  assert.strictEqual(publicCenter.data.center.printCenterName, 'Integration Print Center');
  assert.strictEqual(publicCenter.data.center.id, undefined, 'Public center payloads must not expose Mongo IDs.');

  function uploadForm(name) {
    const form = new FormData();
    form.append('document', new Blob(['%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'], { type: 'application/pdf' }), name);
    form.append('centerCode', registration.data.user.centerCode);
    form.append('copies', '1');
    form.append('colorMode', 'black-white');
    form.append('paperSize', 'A4');
    form.append('printSide', 'single');
    form.append('instructions', 'Integration validation');
    form.append('qrToken', qrToken);
    return form;
  }

  const primaryKey = crypto.randomUUID();
  const upload = await request('/api/print-requests', { method: 'POST', headers: { 'idempotency-key': primaryKey }, body: uploadForm('integration.pdf') });
  assert.strictEqual(upload.response.status, 201);
  const publicRequestId = upload.data.printRequest.requestId;

  const duplicate = await request('/api/print-requests', { method: 'POST', headers: { 'idempotency-key': primaryKey }, body: uploadForm('integration.pdf') });
  assert.strictEqual(duplicate.response.status, 200);
  assert.strictEqual(duplicate.data.printRequest.requestId, upload.data.printRequest.requestId);

  const concurrent = await Promise.all(
    Array.from({ length: 100 }, (_, index) => request('/api/print-requests', {
      method: 'POST',
      headers: { 'idempotency-key': crypto.randomUUID() },
      body: uploadForm(`concurrent-${index}.pdf`),
    })),
  );
  concurrent.forEach((result) => assert.strictEqual(result.response.status, 201));
  assert.strictEqual(new Set(concurrent.map((result) => result.data.printRequest.requestId)).size, 100);

  const requests = await request('/api/print-requests', { headers: authorization });
  assert.strictEqual(requests.response.status, 200);
  assert.strictEqual(requests.data.requests.length, 100, 'The first page is deliberately capped at 100 rows.');
  assert.strictEqual(requests.data.pagination.total, 101, 'Every concurrent upload must be persisted independently.');
  const secondPage = await request('/api/print-requests?page=2&limit=100', { headers: authorization });
  assert.strictEqual(secondPage.response.status, 200);
  const uploadId = [...requests.data.requests, ...secondPage.data.requests].find((item) => item.requestId === publicRequestId).id;
  assert.ok(uploadId);

  let completedRequest;
  // new → pending (via status transition)
  let transition = await request(`/api/print-requests/${uploadId}/status`, {
    method: 'PATCH',
    headers: { ...authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'pending' }),
  });
  assert.strictEqual(transition.response.status, 200);
  assert.strictEqual(transition.data.request.status, 'pending');

  // pending → completed (direct transition, valid per state machine)
  transition = await request(`/api/print-requests/${uploadId}/status`, {
    method: 'PATCH',
    headers: { ...authorization, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'completed' }),
  });
  assert.strictEqual(transition.response.status, 200);
  assert.strictEqual(transition.data.request.status, 'completed');
  completedRequest = transition.data.request;
  const retentionRemaining = new Date(completedRequest.deleteAt).getTime() - Date.now();
  assert.ok(retentionRemaining >= 295_000 && retentionRemaining <= 300_000, 'Completed uploads must receive the default five-minute retention period.');

  const completed = await request('/api/queues/completed', { headers: authorization });
  assert.strictEqual(completed.response.status, 200);
  assert.strictEqual(completed.data.requests.length, 1);

  const report = await request('/api/reports', { headers: authorization });
  assert.strictEqual(report.response.status, 200);
  assert.strictEqual(report.data.report.completedJobs, 1);

  const dashboard = await request('/api/dashboard', { headers: authorization });
  assert.strictEqual(dashboard.response.status, 200);
  assert.strictEqual(dashboard.data.summary.completedRequests, 1);

  // The integration server deliberately uses a non-default UPLOADS_ROOT.
  // Move the scheduled job due now to prove the retention worker removes the
  // database record *and* the actual document from that configured storage.
  const storedBeforeCleanup = await PrintRequest.findById(uploadId).lean();
  assert.ok(storedBeforeCleanup?.filePath);
  await fs.access(storedBeforeCleanup.filePath);
  await DeleteJob.updateOne({ uploadId }, { $set: { runAt: new Date(Date.now() - 1_000), status: 'scheduled' } });
  await processDueDeleteJobs();
  const missing = await request(`/api/print-requests/${uploadId}`, { headers: authorization });
  assert.strictEqual(missing.response.status, 404);
  await assert.rejects(fs.access(storedBeforeCleanup.filePath));
  process.stdout.write('End-to-end API integration checks passed.\n');
}

run()
  .then(async () => {
    await closeServer();
    await mongoose.connection.dropDatabase();
    await mongoose.disconnect();
    await fs.rm(integrationUploadsRoot, { recursive: true, force: true });
    process.exit(0);
  })
  .catch(async (error) => {
    console.error(error);
    await closeServer().catch(() => undefined);
    await mongoose.connection.dropDatabase().catch(() => undefined);
    await mongoose.disconnect().catch(() => undefined);
    await fs.rm(integrationUploadsRoot, { recursive: true, force: true }).catch(() => undefined);
    process.exit(1);
  });
