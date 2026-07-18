const { emitToCenter } = require('./socketService');

function emitRefreshEvents(centerId, reason, payload = {}) {
  const update = { reason, occurredAt: new Date().toISOString(), ...payload };
  emitToCenter(centerId, 'dashboard:updated', update);
  emitToCenter(centerId, 'reports:updated', update);
}

module.exports = { emitRefreshEvents };
