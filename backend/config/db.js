const mongoose = require('mongoose');

// serverSelectionTimeoutMS only bounds the *initial* connection attempt. Once
// connected, a command sent on a stalled socket (dropped Wi-Fi, host machine
// sleep/wake, VM/WSL network blips, pool exhaustion) has historically had no
// upper bound at all: no error, no timeout, the request just hangs forever.
// That silently strands an already-saved upload file on disk while the
// customer's browser spins on "Uploading 0%" with nothing to time out
// against. socketTimeoutMS/heartbeat settings below make a stalled command
// fail fast with a real error instead of hanging indefinitely, and
// bufferTimeoutMS stops Mongoose from queuing operations forever while
// disconnected.
mongoose.set('bufferTimeoutMS', Number(process.env.MONGO_BUFFER_TIMEOUT_MS || 10000));

const connectDB = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI must be configured.');
  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: Number(process.env.MONGO_CONNECT_TIMEOUT_MS || 10000),
    // A shop can receive many simultaneous mobile uploads. Keep enough Mongo
    // connections available for upload inserts, dashboard reads, and Socket.IO
    // authentication without serialising the first hundred customers.
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 100),
    minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE || 10),
    // Kill a command stuck on a stalled/half-open socket instead of waiting
    // forever for a TCP-level failure that may never arrive.
    socketTimeoutMS: Number(process.env.MONGO_SOCKET_TIMEOUT_MS || 20000),
    connectTimeoutMS: Number(process.env.MONGO_CONNECT_SOCKET_TIMEOUT_MS || 10000),
    // Detect a dead connection quickly so the pool replaces it instead of
    // handing it out for the next customer's upload.
    heartbeatFrequencyMS: Number(process.env.MONGO_HEARTBEAT_MS || 10000),
    maxIdleTimeMS: Number(process.env.MONGO_MAX_IDLE_MS || 60000),
  });
  console.log('MongoDB connected successfully');
};

module.exports = connectDB;