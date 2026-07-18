const crypto = require('crypto');

function getQrSecret() {
  return process.env.QR_SIGNING_SECRET || process.env.JWT_SECRET;
}

function signQrPayload(payload) {
  const key = crypto.createHash('sha256').update(getQrSecret()).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const encrypted = `${iv.toString('base64url')}.${ciphertext.toString('base64url')}.${cipher.getAuthTag().toString('base64url')}`;
  const signature = crypto.createHmac('sha256', getQrSecret()).update(encrypted).digest('base64url');
  return `${encrypted}.${signature}`;
}

function verifyQrPayload(token) {
  const [iv, ciphertext, tag, signature] = String(token).split('.');
  if (!iv || !ciphertext || !tag || !signature) return null;
  const encrypted = `${iv}.${ciphertext}.${tag}`;
  const expected = crypto.createHmac('sha256', getQrSecret()).update(encrypted).digest('base64url');
  const signatureBuffer = Buffer.from(signature);
  const expectedBuffer = Buffer.from(expected);
  if (signatureBuffer.length !== expectedBuffer.length || !crypto.timingSafeEqual(signatureBuffer, expectedBuffer)) return null;
  const key = crypto.createHash('sha256').update(getQrSecret()).digest();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  const plainText = Buffer.concat([decipher.update(Buffer.from(ciphertext, 'base64url')), decipher.final()]).toString('utf8');
  return JSON.parse(plainText);
}

function hashToken(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

function randomToken(bytes = 32) {
  return crypto.randomBytes(bytes).toString('base64url');
}

module.exports = { signQrPayload, verifyQrPayload, hashToken, randomToken };
