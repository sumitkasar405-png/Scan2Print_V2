const path = require('path');

// Keep upload storage configurable so production can mount a persistent shared
// volume at the same location on every API/worker instance. The default is
// intentionally inside the backend for local development.
const uploadsRoot = path.resolve(
  process.env.UPLOADS_ROOT || path.join(__dirname, '..', 'uploads'),
);
const temporaryDirectory = path.join(uploadsRoot, 'tmp');

module.exports = { uploadsRoot, temporaryDirectory };
