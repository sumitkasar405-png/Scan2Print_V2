const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const { createClient } = require('redis');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { getCenterForUser } = require('./centerService');
const { allowedBrowserOrigins } = require('../utils/publicUrl');

let io;
let redisPublisher;
let redisSubscriber;

function centerRoom(centerId) {
  return `center:${String(centerId)}`;
}

function initializeSocket(httpServer) {
  if (io) return io;
  const origins = allowedBrowserOrigins();
  io = new Server(httpServer, { cors: { origin: origins, credentials: true } });
  io.use(async (socket, next) => {
    try {
      const rawToken = socket.handshake.auth?.token || socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!rawToken) return next(new Error('Authentication required'));
      const payload = jwt.verify(rawToken, process.env.JWT_SECRET);
      if (payload.type !== 'access') return next(new Error('Authentication failed'));
      const user = await User.findById(payload.sub || payload.userId).select('-password');
      if (!user || user.active === false) return next(new Error('Authentication failed'));
      socket.user = user;
      socket.center = await getCenterForUser(user);
      if (!socket.center || socket.center.status !== 'active') return next(new Error('Print center is unavailable'));
      return next();
    } catch (error) { return next(new Error('Authentication failed')); }
  });
  io.on('connection', (socket) => {
    socket.join(centerRoom(socket.center._id));
    socket.emit('socket:ready', { centerId: String(socket.center._id) });
    socket.on('subscribe-center', (requestedCenterId, acknowledge) => {
      const authorized = String(requestedCenterId) === String(socket.center._id);
      if (authorized) socket.join(centerRoom(requestedCenterId));
      if (typeof acknowledge === 'function') acknowledge({ success: authorized });
    });
  });
  return io;
}

/**
 * Enable cross-process room broadcasts when REDIS_URL is configured. Local
 * development remains dependency-free at runtime; production clusters share
 * every center room so an upload handled by one node reaches dashboards on
 * every other node immediately.
 */
async function enableSocketScaling() {
  const redisUrl = String(process.env.REDIS_URL || '').trim();
  if (!redisUrl || !io || redisPublisher) return;

  redisPublisher = createClient({ url: redisUrl });
  redisSubscriber = redisPublisher.duplicate();
  redisPublisher.on('error', (error) => console.error('Socket Redis publisher error:', error.message));
  redisSubscriber.on('error', (error) => console.error('Socket Redis subscriber error:', error.message));
  try {
    await Promise.all([redisPublisher.connect(), redisSubscriber.connect()]);
    io.adapter(createAdapter(redisPublisher, redisSubscriber));
    console.log('Socket.IO Redis adapter enabled');
  } catch (error) {
    await Promise.all([redisPublisher.disconnect().catch(() => undefined), redisSubscriber.disconnect().catch(() => undefined)]);
    redisPublisher = undefined;
    redisSubscriber = undefined;
    throw new Error(`Unable to enable Socket.IO Redis adapter: ${error.message}`);
  }
}

async function closeSocketScaling() {
  await Promise.all([
    redisPublisher?.close().catch(() => undefined),
    redisSubscriber?.close().catch(() => undefined),
  ]);
  redisPublisher = undefined;
  redisSubscriber = undefined;
}

function emitToCenter(centerId, event, payload) {
  if (!io) return;
  io.to(centerRoom(centerId)).emit(event, payload);

  // Keep the original colon-delimited events for existing clients while
  // publishing the public real-time contract used by the Angular workflow.
  const aliases = {
    'upload:new': ['uploadCreated'],
    'upload:updated': ['uploadUpdated'],
    'upload:completed': ['uploadUpdated', 'printCompleted'],
    'queue:updated': ['queueUpdated'],
    'printer:status': ['printerStatus'],
    'upload:deleted': ['fileDeleted'],
  };
  (aliases[event] || []).forEach((alias) => io.to(centerRoom(centerId)).emit(alias, payload));
}

function getIo() { return io; }

module.exports = { initializeSocket, enableSocketScaling, closeSocketScaling, emitToCenter, getIo };
