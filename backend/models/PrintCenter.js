const mongoose = require('mongoose');

const printCenterSchema = new mongoose.Schema({
  ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true, index: true },
  shopId: { type: String, required: true, unique: true, uppercase: true, index: true },
  centerCode: { type: String, required: true, unique: true, uppercase: true, index: true },
  name: { type: String, required: true, trim: true },
  address: { type: String, trim: true, default: '' },
  logo: { type: String, default: '' },
  uploadUrl: { type: String, required: true },
  qrCodeImage: { type: String, default: '' },
  qrId: { type: mongoose.Schema.Types.ObjectId, ref: 'QRCode', default: null },
  status: { type: String, enum: ['active', 'disabled', 'suspended'], default: 'active', index: true },
  subscriptionId: { type: mongoose.Schema.Types.ObjectId, ref: 'Subscription', default: null },
  // MQTT identity for this center's local Print Agent. Self-service: the
  // owner generates this from the dashboard (no admin/SSH step). Mosquitto
  // validates it dynamically against this hash on every connect via the
  // mosquitto-go-auth HTTP backend — see backend/mosquitto/README.md.
  mqttUsername: { type: String, default: '' },
  mqttApiKeyHash: { type: String, default: '' },
  mqttCredentialIssuedAt: { type: Date, default: null },
}, { timestamps: true, collection: 'printcenters' });

module.exports = mongoose.models.PrintCenter || mongoose.model('PrintCenter', printCenterSchema);
