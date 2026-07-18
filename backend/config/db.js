const mongoose = require('mongoose');

const connectDB = async () => {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI must be configured.');
  await mongoose.connect(process.env.MONGO_URI, {
    serverSelectionTimeoutMS: Number(process.env.MONGO_CONNECT_TIMEOUT_MS || 10000),
    // A shop can receive many simultaneous mobile uploads. Keep enough Mongo
    // connections available for upload inserts, dashboard reads, and Socket.IO
    // authentication without serialising the first hundred customers.
    maxPoolSize: Number(process.env.MONGO_MAX_POOL_SIZE || 100),
    minPoolSize: Number(process.env.MONGO_MIN_POOL_SIZE || 10),
  });
  console.log('MongoDB connected successfully');
};

module.exports = connectDB;
