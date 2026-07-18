const express = require('express');
const auth = require('../middleware/authMiddleware');
const { getSettings, updateSettings, backupSettings, restoreSettings } = require('../controllers/settingsController');
const router = express.Router();
router.get('/', auth, getSettings);
router.put('/', auth, updateSettings);
router.get('/backup', auth, backupSettings);
router.post('/restore', auth, restoreSettings);
module.exports = router;
