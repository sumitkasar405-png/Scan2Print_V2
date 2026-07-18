const { validationResult } = require('express-validator');

function validate(req, res, next) {
  const result = validationResult(req);
  if (result.isEmpty()) return next();
  return res.status(422).json({ success: false, message: 'Validation failed.', details: result.array().map((entry) => ({ field: entry.path, message: entry.msg })) });
}

module.exports = validate;
