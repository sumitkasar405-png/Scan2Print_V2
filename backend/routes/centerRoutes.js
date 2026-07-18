const express = require('express');


const router =
  express.Router();


const {
  getPublicPrintCenter
} = require(
  '../controllers/centerController'
);


// ================= GET PUBLIC PRINT CENTER =================

router.get(
  '/:centerCode',
  getPublicPrintCenter
);


// ================= EXPORT ROUTER =================

module.exports = router;
