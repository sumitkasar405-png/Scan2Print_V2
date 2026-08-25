const Counter = require('../models/Counter');

async function nextSequence(name) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const counter = await Counter.findOneAndUpdate(
        { name },
        { $inc: { value: 1 } },
        { returnDocument: 'after', upsert: true, setDefaultsOnInsert: true },
      );
      return counter.value;
    } catch (error) {
      if (error?.code !== 11000 || attempt === 2) throw error;
    }
  }
  throw new Error(`Unable to allocate a sequence for ${name}.`);
}

async function nextPublicId(name, prefix) {
  const sequence = await nextSequence(name);
  return { sequence, value: `${prefix}-${String(sequence).padStart(6, '0')}` };
}

// Customer-facing token number: resets to 1 for each QR code, once per
// business day (see getBusinessDateKey in utils/businessDay.js). This is
// deliberately a *different* counter from the internal sequenceNumber
// above — sequenceNumber must stay globally unique and never reset (it's
// what the unique index / dedupe logic relies on); tokenNumber is purely
// what gets shown to the customer/staff as "today's number".
async function nextTokenNumber(qrId, dateKey) {
  return nextSequence(`token:${qrId}:${dateKey}`);
}

async function generateCenterCode() {
  const { value } = await nextPublicId('centerCode', 'S2P');
  return value;
}

module.exports = { nextSequence, nextPublicId, nextTokenNumber, generateCenterCode };