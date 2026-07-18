/*
 * Exercises a running Scan2Print API without starting an isolated test
 * server.  It creates clearly named E2E centers and sends real multipart
 * requests that match Android and iPhone browser traffic.  Run the prepare
 * phase, restart the API, then run verify to cover persistence and retention.
 *
 *   node scripts/live-e2e.js prepare <suffix>
 *   node scripts/live-e2e.js verify <suffix> <permanent-qr-record-id>
 */
const assert = require('assert/strict');
const crypto = require('crypto');
const WebSocket = require('ws');

const baseUrl = String(process.env.E2E_BASE_URL || 'http://127.0.0.1:5000').replace(/\/+$/, '');
const [phase, suffix, expectedQrId] = process.argv.slice(2);
const password = 'E2EPass!123';
const prefix = `e2e-${suffix}`;

if (!['prepare', 'verify'].includes(phase) || !/^[a-z0-9-]{6,60}$/i.test(suffix || '')) {
  throw new Error('Usage: node scripts/live-e2e.js <prepare|verify> <safe-suffix> [permanent-qr-record-id]');
}

const passed = [];
function pass(name) { passed.push(name); }
function owner(which) {
  const digits = crypto.createHash('sha256').update(`${suffix}-${which}`).digest('hex').replace(/\D/g, '').padEnd(10, '7').slice(0, 10);
  return {
    fullName: `E2E ${which} Owner`,
    username: `${prefix}-${which}`,
    mobile: `9${digits.slice(1)}`,
    email: `${prefix}-${which}@example.test`,
    printCenterName: `E2E ${which} Print Shop ${suffix}`,
    address: '1 End-to-End Test Lane, Pune',
    password,
  };
}

async function api(path, options = {}) {
  const response = await fetch(`${baseUrl}${path}`, options);
  const body = Buffer.from(await response.arrayBuffer());
  let data = null;
  try { data = JSON.parse(body.toString('utf8')); } catch { /* binary response */ }
  return { response, data, body };
}

function authorization(token) { return { authorization: `Bearer ${token}` }; }
function assertStatus(result, status, context) {
  assert.equal(result.response.status, status, `${context}: ${result.data?.message || result.response.statusText}`);
}

function zip(entries) {
  let offset = 0;
  const local = [];
  const central = [];
  for (const [name, contents] of entries) {
    const fileName = Buffer.from(name, 'utf8');
    const data = Buffer.from(contents);
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0);
    header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0, 6);
    header.writeUInt16LE(0, 8);
    header.writeUInt32LE(0, 14); // CRC is intentionally not relied on by the upload validator.
    header.writeUInt32LE(data.length, 18);
    header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(fileName.length, 26);
    local.push(header, fileName, data);

    const directory = Buffer.alloc(46);
    directory.writeUInt32LE(0x02014b50, 0);
    directory.writeUInt16LE(20, 4);
    directory.writeUInt16LE(20, 6);
    directory.writeUInt16LE(0, 8);
    directory.writeUInt16LE(0, 10);
    directory.writeUInt32LE(0, 16);
    directory.writeUInt32LE(data.length, 20);
    directory.writeUInt32LE(data.length, 24);
    directory.writeUInt16LE(fileName.length, 28);
    directory.writeUInt32LE(offset, 42);
    central.push(directory, fileName);
    offset += header.length + fileName.length + data.length;
  }
  const directory = Buffer.concat(central);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(directory.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...local, directory, eocd]);
}

function testFiles() {
  return [
    { extension: 'pdf', mime: 'application/pdf', bytes: Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n') },
    { extension: 'docx', mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', bytes: zip([
      ['[Content_Types].xml', '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'],
      ['word/document.xml', '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"/>'],
    ]) },
    { extension: 'jpg', mime: 'image/jpeg', bytes: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xd9]) },
    { extension: 'png', mime: 'image/png', bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]) },
    { extension: 'zip', mime: 'application/zip', bytes: zip([['proof.txt', 'Scan2Print E2E ZIP upload']]) },
  ];
}

function uploadForm({ centerCode, qrToken, file }) {
  const form = new FormData();
  form.append('document', new Blob([file.bytes], { type: file.mime }), file.name);
  form.append('centerCode', centerCode);
  form.append('copies', '1');
  form.append('colorMode', 'black-white');
  form.append('paperSize', 'A4');
  form.append('printSide', 'single');
  form.append('instructions', 'Live end-to-end upload test');
  form.append('qrToken', qrToken);
  return form;
}

async function login(credentials) {
  const result = await api('/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: credentials.email, password, rememberMe: false }),
  });
  assertStatus(result, 200, 'Owner login');
  assert.ok(result.data?.token, 'Owner login must return an access token.');
  return result.data;
}

function connectDashboardSocket({ token, frontendOrigin }) {
  const wsUrl = baseUrl.replace(/^http/i, 'ws') + '/socket.io/?EIO=4&transport=websocket';
  const socket = new WebSocket(wsUrl, { headers: { Origin: frontendOrigin } });
  let readyResolve;
  let readyReject;
  let uploadResolve;
  const uploads = [];
  const ready = new Promise((resolve, reject) => { readyResolve = resolve; readyReject = reject; });
  const failTimer = setTimeout(() => readyReject(new Error('Timed out connecting the dashboard Socket.IO client.')), 10_000);
  socket.on('error', (error) => readyReject(error));
  socket.on('message', (raw) => {
    const packet = String(raw);
    if (packet === '2') { socket.send('3'); return; }
    if (packet.startsWith('0')) { socket.send(`40${JSON.stringify({ token })}`); return; }
    if (!packet.startsWith('42')) return;
    let event;
    try { event = JSON.parse(packet.slice(2)); } catch { return; }
    if (event[0] === 'socket:ready') {
      clearTimeout(failTimer);
      readyResolve(event[1]);
    }
    if (event[0] === 'upload:new') {
      uploads.push(event[1]);
      uploadResolve?.();
    }
  });
  return {
    ready,
    async waitForUploads(count) {
      const deadline = Date.now() + 15_000;
      while (uploads.length < count && Date.now() < deadline) {
        await new Promise((resolve) => { uploadResolve = resolve; setTimeout(resolve, 500); });
      }
      assert.equal(uploads.length, count, `Dashboard should receive ${count} real-time upload events.`);
      return uploads;
    },
    close() { socket.close(); },
  };
}

async function prepare() {
  const registrationA = await api('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(owner('a')) });
  assertStatus(registrationA, 201, 'Register print shop A');
  const registrationB = await api('/api/auth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(owner('b')) });
  assertStatus(registrationB, 201, 'Register print shop B');
  const shopA = registrationA.data;
  const shopB = registrationB.data;
  assert.ok(shopA.qr?.url && shopA.qr?.id && shopA.qr.image?.startsWith('data:image/png;base64,'), 'Registration must issue a permanent QR image and URL.');
  pass('Registered two new print shops and generated permanent QR records.');

  const qrUrl = new URL(shopA.qr.url);
  const qrToken = qrUrl.searchParams.get('qr');
  assert.ok(qrToken, 'QR URL must contain its signed capability token.');
  const frontendOrigin = qrUrl.origin;
  const customerPage = await fetch(qrUrl);
  const customerHtml = await customerPage.text();
  assert.equal(customerPage.status, 200, 'Customer QR page must load.');
  assert.match(customerHtml, /<app-root>/i, 'Customer QR page must be served by the Angular app.');
  const socketClient = await fetch(`${frontendOrigin}/socket.io/socket.io.js`);
  assert.equal(socketClient.status, 200, 'The customer/dashboard frontend must receive the Socket.IO client.');
  pass('QR URL opens the deployed customer application and its real-time client asset.');

  const devices = [
    { name: 'Android mobile-data', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/125 Mobile Safari/537.36', forwardedFor: '203.0.113.10' },
    { name: 'Android alternate-network', userAgent: 'Mozilla/5.0 (Linux; Android 13; SM-S918B) AppleWebKit/537.36 Chrome/124 Mobile Safari/537.36', forwardedFor: '198.51.100.25' },
    { name: 'iPhone', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 Version/17.4 Mobile/15E148 Safari/604.1', forwardedFor: '192.0.2.40' },
  ];
  for (const device of devices) {
    const publicCenter = await api(`/api/public/centers/${encodeURIComponent(shopA.user.centerCode)}?qr=${encodeURIComponent(qrToken)}`, {
      headers: { Origin: frontendOrigin, 'User-Agent': device.userAgent, 'X-Forwarded-For': device.forwardedFor },
    });
    assertStatus(publicCenter, 200, `${device.name} QR lookup`);
    assert.equal(publicCenter.response.headers.get('access-control-allow-origin'), frontendOrigin, `${device.name} must be permitted by CORS.`);
    assert.equal(publicCenter.data?.center?.centerCode, shopA.user.centerCode, `${device.name} must receive shop A only.`);
  }
  const missingQr = await api(`/api/public/centers/${encodeURIComponent(shopA.user.centerCode)}`);
  assertStatus(missingQr, 403, 'Public center lookup without scanning QR');
  pass('Android- and iPhone-shaped public sessions open the QR-protected customer endpoint without owner authentication.');

  const ownerA = await login(owner('a'));
  const socket = connectDashboardSocket({ token: ownerA.token, frontendOrigin });
  const ready = await socket.ready;
  assert.equal(ready.centerId, shopA.user.id, 'Dashboard socket must join only shop A.');
  const files = testFiles();
  const uploadCases = devices.flatMap((device) => files.map((source) => ({
    device,
    file: { ...source, name: `${prefix}-${device.name.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}.${source.extension}` },
  })));
  const uploads = await Promise.all(uploadCases.map(async ({ device, file }) => {
    const result = await api('/api/print-requests', {
      method: 'POST',
      headers: {
        Origin: frontendOrigin, 'User-Agent': device.userAgent, 'X-Forwarded-For': device.forwardedFor,
        'Idempotency-Key': crypto.randomUUID(),
      },
      body: uploadForm({ centerCode: shopA.user.centerCode, qrToken, file }),
    });
    assertStatus(result, 201, `${device.name} ${file.extension.toUpperCase()} upload`);
    assert.equal(result.data?.printCenter?.centerCode, shopA.user.centerCode, 'Public upload must target its scanned shop.');
    return { file, result };
  }));
  const liveEvents = await socket.waitForUploads(uploadCases.length);
  socket.close();
  assert.ok(liveEvents.every((event) => event.centerId === shopA.user.id), 'Every real-time event must be scoped to shop A.');
  pass('Fifteen simultaneous PDF, DOCX, JPG, PNG, and ZIP uploads succeeded from three simulated phone sessions without customer login.');
  pass('The authenticated shop A dashboard received every simultaneous upload in real time and no cross-shop event.');

  const requestsA = await api('/api/print-requests?limit=100', { headers: authorization(ownerA.token) });
  assertStatus(requestsA, 200, 'Shop A dashboard list');
  const uploadedNames = new Set(uploads.map(({ file }) => file.name));
  const storedUploads = requestsA.data.requests.filter((request) => uploadedNames.has(request.originalFileName));
  assert.equal(storedUploads.length, uploadCases.length, 'Every simultaneous upload must persist in shop A.');
  for (const file of files) {
    const stored = storedUploads.find((request) => request.originalFileName.endsWith(`.${file.extension}`));
    const downloaded = await api(`/api/print-requests/${stored.id}/document`, { headers: authorization(ownerA.token) });
    assertStatus(downloaded, 200, `Stored ${file.extension.toUpperCase()} retrieval`);
    assert.deepEqual(downloaded.body, file.bytes, `${file.extension.toUpperCase()} bytes must be stored without corruption.`);
  }
  pass('All five supported file types are retrievable from protected shop A storage with unchanged bytes.');

  const ownerB = await login(owner('b'));
  const requestsB = await api('/api/print-requests?limit=100', { headers: authorization(ownerB.token) });
  assertStatus(requestsB, 200, 'Shop B dashboard list');
  assert.equal(requestsB.data.requests.filter((request) => uploadedNames.has(request.originalFileName)).length, 0, 'Shop B must not see shop A uploads.');
  const crossShopRead = await api(`/api/print-requests/${storedUploads[0].id}`, { headers: authorization(ownerB.token) });
  assertStatus(crossShopRead, 404, 'Cross-shop request read');
  pass('Shop B cannot list or read any file uploaded to shop A.');

  const logout = await api('/api/auth/logout', {
    method: 'POST', headers: { ...authorization(ownerA.token), 'content-type': 'application/json' },
    body: JSON.stringify({ refreshToken: ownerA.refreshToken }),
  });
  assertStatus(logout, 200, 'Shop A logout');
  const relogin = await login(owner('a'));
  const currentQr = await api('/api/qr', { headers: authorization(relogin.token) });
  assertStatus(currentQr, 200, 'Permanent QR after logout/login');
  assert.equal(currentQr.data.qr?.qrId, shopA.qr.id, 'Logout/login must not rotate the permanent QR record.');
  assert.equal(currentQr.data.qr?.url, shopA.qr.url, 'Logout/login must not change the permanent QR URL.');
  pass('The permanent QR remains unchanged after shop logout and login.');

  const setting = await api('/api/settings', {
    method: 'PUT', headers: { ...authorization(relogin.token), 'content-type': 'application/json' },
    body: JSON.stringify({ autoDeleteMinutes: 1 }),
  });
  assertStatus(setting, 200, 'Set one-minute retention');
  const retentionFile = { ...files[0], name: `${prefix}-retention.pdf` };
  const retentionUpload = await api('/api/print-requests', {
    method: 'POST', headers: { Origin: frontendOrigin, 'Idempotency-Key': crypto.randomUUID() },
    body: uploadForm({ centerCode: shopA.user.centerCode, qrToken, file: retentionFile }),
  });
  assertStatus(retentionUpload, 201, 'Retention test upload');
  const refreshed = await api('/api/print-requests?limit=100', { headers: authorization(relogin.token) });
  const retention = refreshed.data.requests.find((request) => request.originalFileName === retentionFile.name);
  assert.ok(retention?.id, 'Retention test upload must appear in shop A.');
  for (const status of ['pending', 'printing', 'completed']) {
    const changed = await api(`/api/print-requests/${retention.id}/status`, {
      method: 'PATCH', headers: { ...authorization(relogin.token), 'content-type': 'application/json' }, body: JSON.stringify({ status }),
    });
    assertStatus(changed, 200, `Move retention upload to ${status}`);
  }
  const completed = await api(`/api/print-requests/${retention.id}`, { headers: authorization(relogin.token) });
  assertStatus(completed, 200, 'Completed retention upload');
  const remaining = Date.parse(completed.data.request.deleteAt) - Date.now();
  assert.ok(remaining >= 55_000 && remaining <= 60_500, 'Configured one-minute retention must be scheduled after printing.');
  pass('A printed file receives the configured one-minute automatic deletion schedule.');

  console.log(JSON.stringify({ phase, suffix, qrId: shopA.qr.id, centerCode: shopA.user.centerCode, retentionRequestId: retention.id, passed }, null, 2));
}

async function verify() {
  if (!expectedQrId) throw new Error('The verify phase requires the QR record ID emitted by prepare.');
  const signedIn = await login(owner('a'));
  const qr = await api('/api/qr', { headers: authorization(signedIn.token) });
  assertStatus(qr, 200, 'Permanent QR after API restart');
  assert.equal(qr.data.qr?.qrId, expectedQrId, 'Restart must not rotate the permanent QR record.');
  assert.equal(qr.data.qr?.expiresAt, null, 'Permanent QR must not gain an expiry after restart.');
  const page = await fetch(qr.data.qr.url);
  assert.equal(page.status, 200, 'Permanent QR customer page after API restart');
  pass('The identical permanent QR record and customer page survive an API restart.');

  const requests = await api('/api/print-requests?limit=100', { headers: authorization(signedIn.token) });
  const retention = requests.data.requests.find((request) => request.originalFileName === `${prefix}-retention.pdf`);
  assert.ok(retention?.id, 'Retention upload must survive until its scheduled deletion.');
  const deadline = Date.now() + 85_000;
  let removed = false;
  while (Date.now() < deadline) {
    const item = await api(`/api/print-requests/${retention.id}`, { headers: authorization(signedIn.token) });
    if (item.response.status === 404) { removed = true; break; }
    await new Promise((resolve) => setTimeout(resolve, 2_000));
  }
  assert.ok(removed, 'Completed document record must be removed by the scheduler within its configured retention window.');
  const file = await api(`/api/print-requests/${retention.id}/document`, { headers: authorization(signedIn.token) });
  assertStatus(file, 404, 'Deleted retention document');
  pass('The printed document and its stored file are automatically deleted after the configured retention period.');
  console.log(JSON.stringify({ phase, suffix, passed }, null, 2));
}

(phase === 'prepare' ? prepare() : verify()).catch((error) => {
  console.error(error.stack || error);
  process.exitCode = 1;
});
