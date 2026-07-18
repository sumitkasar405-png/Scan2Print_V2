const mongoose = require('mongoose');

const counterSchema = new mongoose.Schema({
  name: { type: String, required: true, unique: true, index: true },
  value: { type: Number, default: 0 },
}, { timestamps: true, collection: 'counters' });

module.exports = mongoose.models.Counter || mongoose.model('Counter', counterSchema);
