const forbiddenKeys = new Set(['$where', '$function', '$accumulator']);

function sanitizeValue(value) {
  if (Array.isArray(value)) return value.map(sanitizeValue);
  if (!value || typeof value !== 'object') return value;
  for (const key of Object.keys(value)) {
    if (key.startsWith('$') || key.includes('.') || forbiddenKeys.has(key)) delete value[key];
    else value[key] = sanitizeValue(value[key]);
  }
  return value;
}

function sanitizeRequest(req, res, next) {
  if (req.body) sanitizeValue(req.body);
  if (req.params) sanitizeValue(req.params);
  next();
}

module.exports = sanitizeRequest;
