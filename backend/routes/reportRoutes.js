const express = require('express');
const auth = require('../middleware/authMiddleware');
const { getReport, exportReport } = require('../controllers/reportController');
const router = express.Router();
router.get('/', auth, getReport);
router.get('/export', auth, exportReport);
module.exports = router;
