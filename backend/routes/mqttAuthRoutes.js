const express = require('express');
const { authenticateAgent, authorizeTopic } = require('../controllers/mqttAuthController');

const router = express.Router();

// No auth middleware here on purpose — these are called by the Mosquitto
// broker plugin, not a logged-in browser session. They're protected instead
// by the shared MQTT_HTTP_PLUGIN_SECRET checked inside the controller.
router.post('/auth', authenticateAgent);
router.post('/acl', authorizeTopic);

module.exports = router;
