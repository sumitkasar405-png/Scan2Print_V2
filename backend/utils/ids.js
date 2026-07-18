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

module.exports = { nextSequence, nextPublicId };
