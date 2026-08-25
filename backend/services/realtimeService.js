const { emitToCenter } = require('./socketService');
const { dashboardSummary } = require('./reportService');

function emitRefreshEvents(centerId, reason, payload = {}) {
  const update = { reason, occurredAt: new Date().toISOString(), ...payload };
  emitToCenter(centerId, 'dashboard:updated', update);
  emitToCenter(centerId, 'reports:updated', update);
  // Dashboard snapshots are generated asynchronously so a notification
  // failure can never roll back a durable upload or printer transition.
  void emitDashboardSnapshot(centerId, update);
}

async function emitDashboardSnapshot(centerId, update) {
  try {
    const summary = await dashboardSummary(centerId);
    const payload = { ...update, summary };
    emitToCenter(centerId, 'dashboardUpdated', payload);
    emitToCenter(centerId, 'storageUpdated', {
      storageBytes: summary.storageBytes,
      occurredAt: update.occurredAt,
      reason: update.reason,
    });
  } catch (error) {
    // Socket notifications are best effort. The next dashboard GET/reconnect
    // remains authoritative if the filesystem is transiently unavailable.
    console.error('Unable to publish dashboard snapshot:', error.message);
  }
}

module.exports = { emitRefreshEvents, emitDashboardSnapshot };
