const assert = require('assert');
const qrCrypto = require('../utils/crypto');

if (!process.env.JWT_SECRET) process.env.JWT_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
if (!process.env.QR_SIGNING_SECRET) process.env.QR_SIGNING_SECRET = 'abcdef0123456789abcdef0123456789abcdef0123456789abcdef0123456789';

const payload = {
  shopId: 'PRT-000001',
  centerId: '507f1f77bcf86cd799439011',
  qrId: 'smoke-qr',
  issuedAt: Date.now(),
};
const token = qrCrypto.signQrPayload(payload);
assert.deepStrictEqual(qrCrypto.verifyQrPayload(token), payload);
assert.strictEqual(qrCrypto.verifyQrPayload(`${token}x`), null);

require('../services/ippService');
require('../services/printerService');
require('../server');

process.stdout.write('Backend smoke checks passed.\n');
