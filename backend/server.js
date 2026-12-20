const path = require('path');
// Always load the backend's own environment file, even when the server is
// started from the repository root or by a process manager.
require('dotenv').config({ path: path.join(__dirname, '.env'), quiet: true });
const http = require('http');
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const morgan = require('morgan');
const rateLimit = require('express-rate-limit');
const cookieParser = require('cookie-parser');
const mongoose = require('mongoose');
const connectDB = require('./config/db');
const { initializeSocket, enableSocketScaling, closeSocketScaling } = require('./services/socketService');
const { initializeMqtt, isEnabled: isMqttEnabled } = require('./services/mqttService');
const { startCleanupService } = require('./services/cleanupService');
const { heartbeatPrinter, reconcilePrinterJobs } = require('./services/printerService');
const Printer = require('./models/Printer');
const sanitizeRequest = require('./middleware/sanitizeMiddleware');
const { notFound, errorHandler } = require('./middleware/errorMiddleware');
const { allowedBrowserOrigins, isAllowedBrowserOrigin } = require('./utils/publicUrl');

const authRoutes = require('./routes/authRoutes');
const centerRoutes = require('./routes/centerRoutes');
const printRequestRoutes = require('./routes/printRequestRoutes');
const dashboardRoutes = require('./routes/dashboardRoutes');
const queueRoutes = require('./routes/queueRoutes');
const qrRoutes = require('./routes/qrRoutes');
const printerRoutes = require('./routes/printerRoutes');
const mqttAuthRoutes = require('./routes/mqttAuthRoutes');
const reportRoutes = require('./routes/reportRoutes');
const settingsRoutes = require('./routes/settingsRoutes');
const notificationRoutes = require('./routes/notificationRoutes');
const adminRoutes = require('./routes/adminRoutes');
const searchRoutes = require('./routes/searchRoutes');

function validateSigningSecrets() {
  const jwtSecret = process.env.JWT_SECRET || '';
  const qrSecret = process.env.QR_SIGNING_SECRET || '';
  if (!jwtSecret) throw new Error('JWT_SECRET must be configured.');
  if (process.env.NODE_ENV !== 'production') return;
  const invalid = (value) => value.length < 32 || /^replace-with-/i.test(value);
  if (invalid(jwtSecret)) throw new Error('JWT_SECRET must be a non-placeholder value with at least 32 characters in production.');
  if (!qrSecret || invalid(qrSecret)) throw new Error('QR_SIGNING_SECRET must be a non-placeholder value with at least 32 characters in production.');
  const publicUrl = process.env.PUBLIC_APP_URL || process.env.FRONTEND_URL || '';
  if (!/^https:\/\//i.test(publicUrl)) throw new Error('PUBLIC_APP_URL must be a public HTTPS URL in production so permanent QR codes work on Wi-Fi and mobile data.');
}

validateSigningSecrets();
const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
const allowedOrigins = allowedBrowserOrigins();
app.use(cors({ origin(origin, callback) { if (isAllowedBrowserOrigin(origin, allowedOrigins)) return callback(null, true); return callback(new Error('CORS origin not allowed')); }, credentials: true }));
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  // Chrome ignores COOP on plain HTTP origins (including localhost), which
  // makes Google OAuth show a misleading console error during development.
  // Keep the protection enabled in production, where HTTPS is required.
  crossOriginOpenerPolicy: process.env.NODE_ENV === 'production'
    ? { policy: 'same-origin' }
    : false,
}));
app.use(compression());
// QR tokens are capability credentials. Never write their query string to
// access logs, even in development, where morgan's default :url token would
// otherwise reveal it.
morgan.token('safe-url', (req) => String(req.originalUrl || req.url || '').split('?')[0]);
app.use(morgan(
  process.env.NODE_ENV === 'production'
    ? ':remote-addr - :remote-user [:date[clf]] ":method :safe-url HTTP/:http-version" :status :res[content-length] ":referrer" ":user-agent"'
    : ':method :safe-url :status :response-time ms - :res[content-length]',
  { skip: (req) => req.path === '/api/health' },
));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(cookieParser());
app.use(sanitizeRequest);
const generalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  // Multiple customers may share one carrier NAT or shop Wi-Fi address. The
  // public endpoint still has QR-token and file validation protection, so the
  // default must accommodate at least 100 concurrent customers.
  limit: Number(process.env.RATE_LIMIT_MAX || 2000),
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  message: { success: false, message: 'Too many requests. Please wait a moment and try again.' },
});
const authLimiter = rateLimit({ windowMs: 15 * 60 * 1000, limit: 20, standardHeaders: 'draft-8', legacyHeaders: false, message: { success: false, message: 'Too many authentication attempts. Please try again later.' } });
app.use('/api', generalLimiter);
app.use('/api/auth', authLimiter);

app.get('/', (req, res) => res.json({ success: true, message: 'Scan2Print Backend API Running' }));
app.get('/api/health', (req, res) => {
  const databaseReady = mongoose.connection.readyState === 1;
  res.status(databaseReady ? 200 : 503).json({
    success: databaseReady,
    status: databaseReady ? 'ok' : 'degraded',
    database: databaseReady ? 'connected' : 'disconnected',
    timestamp: new Date().toISOString(),
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/public/centers', centerRoutes);
app.use('/api/centers', centerRoutes);
app.use('/api/print-requests', printRequestRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/queues', queueRoutes);
app.use('/api/qr', qrRoutes);
app.use('/api/printers', printerRoutes);
app.use('/api/mqtt', mqttAuthRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/search', searchRoutes);
app.use('/api/statistics', dashboardRoutes);
app.use(notFound);
app.use(errorHandler);

const server = http.createServer(app);
// Explicit, user-friendly bounds for slow mobile uploads. A request only
// times out after six minutes without finishing, while idle keep-alive
// connections are released promptly instead of consuming every socket.
server.requestTimeout = Number(process.env.HTTP_REQUEST_TIMEOUT_MS || 6 * 60 * 1000);
server.headersTimeout = Number(process.env.HTTP_HEADERS_TIMEOUT_MS || 65 * 1000);
server.keepAliveTimeout = Number(process.env.HTTP_KEEP_ALIVE_TIMEOUT_MS || 65 * 1000);

let heartbeatInProgress = false;
function startPrinterHeartbeat() {
  setInterval(async () => {
    if (heartbeatInProgress) return;
    heartbeatInProgress = true;
    try {
      const printers = await Printer.find({ enabled: true });
      await Promise.all(printers.map(async (printer) => {
        const updated = await heartbeatPrinter(printer);
        await reconcilePrinterJobs(updated);
      }));
    }
    catch (error) { console.error('Printer heartbeat failed:', error.message); }
    finally { heartbeatInProgress = false; }
  }, 10_000);
}

const PORT = Number(process.env.PORT || 5000);
async function startServer() {
  await connectDB();
  initializeSocket(server);
  await enableSocketScaling();
  if (isMqttEnabled()) initializeMqtt();
  else console.log('MQTT_URL not set — Print Agent (MQTT) support is disabled.');
  await startCleanupService();
  startPrinterHeartbeat();
  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('error', onError);
      reject(error);
    };
    server.once('error', onError);
    server.listen(PORT, '0.0.0.0', () => {
      server.off('error', onError);
      console.log(`Scan2Print server listening on http://localhost:${PORT}`);
      resolve();
    });
  });
}

function shutdown(signal) {
  console.log(`${signal} received; shutting down Scan2Print backend.`);
  server.close(async () => {
    await closeSocketScaling();
    await mongoose.connection.close().catch((error) => console.error('MongoDB shutdown error:', error.message));
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 15000).unref();
}

if (require.main === module) {
  startServer().catch((error) => { console.error('Server startup failed:', error); process.exit(1); });
  process.once('SIGTERM', () => shutdown('SIGTERM'));
  process.once('SIGINT', () => shutdown('SIGINT'));
}

module.exports = { app, server, startServer };
