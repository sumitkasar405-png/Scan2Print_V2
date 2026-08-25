// ============ MQTT dynamic auth (called by the Mosquitto broker plugin) ============
//
// These endpoints are NOT called by browsers or the Angular app — they're
// called by the mosquitto-go-auth plugin running inside your Mosquitto
// broker, once per client connect/subscribe/publish. This is what makes
// Print Agent onboarding fully self-service: a shop owner generates their
// own credentials from the dashboard (see generateAgentCredentials in
// printerController.js) and the broker validates them dynamically against
// this backend — no admin ever touches the broker's config for a new shop.
//
// Setup: see backend/mosquitto/README.md.

const bcrypt = require('bcryptjs');
const PrintCenter = require('../models/PrintCenter');
const asyncHandler = require('../utils/asyncHandler');

function checkPluginSecret(req) {
  const provided = req.query.secret || req.headers['x-mqtt-plugin-secret'];
  const expected = process.env.MQTT_HTTP_PLUGIN_SECRET;
  return Boolean(expected) && provided === expected;
}

function parseCenterId(username) {
  const match = /^center_([a-f0-9]{24})$/i.exec(String(username || ''));
  return match ? match[1] : null;
}

// POST /api/mqtt/auth  { username, password }
// Returns 200 to allow the connection, 401 to deny it.
const authenticateAgent = asyncHandler(async (req, res) => {
  if (!checkPluginSecret(req)) return res.sendStatus(401);
  const { username, password } = req.body || {};
  if (!username || !password) return res.sendStatus(401);

  // The backend's own service account — a single fixed credential set once
  // at platform deploy time (not per shop), checked against env vars only.
  if (username === process.env.MQTT_BACKEND_USERNAME) {
    return password === process.env.MQTT_BACKEND_PASSWORD ? res.sendStatus(200) : res.sendStatus(401);
  }

  const centerId = parseCenterId(username);
  if (!centerId) return res.sendStatus(401);
  const center = await PrintCenter.findById(centerId).select('mqttApiKeyHash mqttUsername');
  if (!center?.mqttApiKeyHash || center.mqttUsername !== username) return res.sendStatus(401);

  const ok = await bcrypt.compare(password, center.mqttApiKeyHash);
  return res.sendStatus(ok ? 200 : 401);
});

// POST /api/mqtt/acl  { username, topic, acc }
// Returns 200 to allow, 401 to deny. Keeps every shop's topics isolated to
// its own centerId namespace; only the backend service account gets
// cross-shop access.
const authorizeTopic = asyncHandler(async (req, res) => {
  if (!checkPluginSecret(req)) return res.sendStatus(401);
  const { username, topic } = req.body || {};
  if (!username || !topic) return res.sendStatus(401);

  if (username === process.env.MQTT_BACKEND_USERNAME) {
    return topic.startsWith('scan2print/') ? res.sendStatus(200) : res.sendStatus(401);
  }

  const centerId = parseCenterId(username);
  if (!centerId) return res.sendStatus(401);
  return topic.startsWith(`scan2print/${centerId}/`) ? res.sendStatus(200) : res.sendStatus(401);
});

module.exports = { authenticateAgent, authorizeTopic };
