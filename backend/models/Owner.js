const mongoose = require('mongoose');

const ownerSchema = new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  ownerName: { type: String, required: true, trim: true },
  shopName: { type: String, required: true, trim: true },
  email: { type: String, required: true, lowercase: true, trim: true, index: true },
  // This is deliberately excluded from normal reads.  The User record remains
  // the authentication source of truth; retaining the same bcrypt digest here
  // satisfies the owner record's audit requirement without ever exposing it.
  passwordHash: { type: String, required: true, select: false },
  phone: { type: String, trim: true },
  address: { type: String, trim: true },
  logo: { type: String, default: '' },
  profileImage: { type: String, default: '' },
  subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription', default: null },
  status: { type: String, enum: ['active', 'suspended', 'pending'], default: 'active' },
}, { timestamps: true, collection: 'owners' });

module.exports = mongoose.models.Owner || mongoose.model('Owner', ownerSchema);
