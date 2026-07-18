const mongoose = require('mongoose');
const subscriptionSchema = new mongoose.Schema({
  centerId: { type: mongoose.Schema.Types.ObjectId, ref: 'PrintCenter', default: null, index: true },
  plan: { type: String, default: 'trial' },
  status: { type: String, enum: ['trial', 'active', 'past_due', 'cancelled', 'expired'], default: 'trial', index: true },
  startsAt: { type: Date, required: true },
  expiresAt: { type: Date, default: null },
  limits: { type: mongoose.Schema.Types.Mixed, default: {} },
}, { timestamps: true, collection: 'subscriptions' });
module.exports = mongoose.models.Subscription || mongoose.model('Subscription', subscriptionSchema);
