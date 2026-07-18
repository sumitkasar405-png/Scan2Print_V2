const express = require('express');
const auth = require('../middleware/authMiddleware');
const { getCurrentQr, regenerateQr, updateQr, downloadQr } = require('../controllers/qrController');
const router = express.Router();
router.get('/', auth, getCurrentQr);
router.post('/regenerate', auth, regenerateQr);
router.get('/:id/download', auth, downloadQr);
router.patch('/:id', auth, updateQr);
module.exports = router;
