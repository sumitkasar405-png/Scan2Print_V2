// ================= MQTT SERVICE (Print Agent bridge) =================
//
// This service lets the cloud backend hand real print jobs to a small
// local "Print Agent" program that runs on each shop's own PC — the only
// place that can actually reach a physical printer.
//
// Topic layout (per print center, isolated by Mosquitto ACLs):
//   scan2print/<centerId>/jobs            backend -> agent   (new print job)
//   scan2print/<centerId>/status          agent   -> backend (job progress/result)
//   scan2print/<centerId>/printer-info    agent   -> backend (local printer list/status)
//   scan2print/<centerId>/agent-presence  agent   -> backend (online/offline, retained + LWT)
//
// The backend connects once, as a service account with wildcard read
// access to status/printer-info/agent-presence and write access to jobs
// (see backend/mosquitto/acl.conf.example).

const mqtt = require('mqtt');
const Printer = require('../models/Printer');
const { emitToCenter } = require('./socketService');

const TOPIC_PREFIX = 'scan2print';

let client = null;

function topics(centerId) {
  return {
    jobs: `${TOPIC_PREFIX}/${centerId}/jobs`,
    status: `${TOPIC_PREFIX}/${centerId}/status`,
    printerInfo: `${TOPIC_PREFIX}/${centerId}/printer-info`,
    presence: `${TOPIC_PREFIX}/${centerId}/agent-presence`,
    control: `${TOPIC_PREFIX}/${centerId}/control`,
  };
}

function isEnabled() {
  return Boolean(String(process.env.MQTT_URL || '').trim());
}

function initializeMqtt() {
  if (client || !isEnabled()) return client;

  client = mqtt.connect(process.env.MQTT_URL, {
    username: process.env.MQTT_BACKEND_USERNAME,
    password: process.env.MQTT_BACKEND_PASSWORD,
    clientId: `scan2print-backend-${Math.random().toString(16).slice(2, 10)}`,
    clean: true,
    reconnectPeriod: 2000,
    connectTimeout: 10_000,
  });

  client.on('connect', () => {
    console.log('MQTT connected — subscribing to agent channels');
    client.subscribe(`${TOPIC_PREFIX}/+/status`, { qos: 1 });
    client.subscribe(`${TOPIC_PREFIX}/+/printer-info`, { qos: 1 });
    client.subscribe(`${TOPIC_PREFIX}/+/agent-presence`, { qos: 1 });
  });

  client.on('reconnect', () => console.log('MQTT reconnecting...'));
  client.on('error', (error) => console.error('MQTT error:', error.message));

  client.on('message', (topic, payload) => {
    const parts = topic.split('/');
    const centerId = parts[1];
    const channel = parts[2];
    let data;
    try { data = JSON.parse(payload.toString('utf8')); } catch (error) { return; }

    if (channel === 'status') return void handleJobStatus(centerId, data);
    if (channel === 'printer-info') return void handlePrinterInfo(centerId, data);
    if (channel === 'agent-presence') return void handleAgentPresence(centerId, data);
  });

  return client;
}

/**
 * Publishes a print job to the shop's local agent instead of running an OS
 * print command in this process. Returns the same shape sendToSystemSpooler
 * returns so startPrinterJob() doesn't need special-casing beyond the call
 * site — completionConfirmed stays false because completion arrives later,
 * asynchronously, over the `status` topic once the agent has actually
 * printed the document.
 */
async function publishJob(centerId, { job, printer, upload }) {
  if (!client) throw new Error('MQTT is not configured (set MQTT_URL in .env).');
  const { jobs } = topics(centerId);
  const message = {
    jobId: String(job._id),
    uploadId: String(upload._id),
    printerId: String(printer._id),
    printerName: printer.systemName || printer.name,
    fileName: upload.fileName,
    copies: upload.copies,
    colorMode: upload.colorMode,
    paperSize: upload.paperSize,
    printSide: upload.printSide,
    orientation: upload.orientation,
    // The agent downloads the actual bytes itself, authenticated as the
    // shop's own account — the broker only ever carries metadata, never
    // the document contents.
    documentPath: `/api/print-requests/${upload._id}/document`,
  };
  await new Promise((resolve, reject) => {
    client.publish(jobs, JSON.stringify(message), { qos: 1 }, (error) => (error ? reject(error) : resolve()));
  });
  return { externalJobId: `agent-${message.jobId}`, systemJobId: '', spoolerSeen: false, completionConfirmed: false };
}

/**
 * Sends a pause/resume/cancel/restart instruction to the shop's agent for
 * actions that don't fit the job-dispatch flow above.
 */
async function publishControl(centerId, { action, printerId, job }) {
  if (!client) throw new Error('MQTT is not configured (set MQTT_URL in .env).');
  const { control } = topics(centerId);
  const message = { action, printerId: String(printerId), jobId: job ? String(job._id) : null, externalJobId: job?.externalJobId || null };
  await new Promise((resolve, reject) => {
    client.publish(control, JSON.stringify(message), { qos: 1 }, (error) => (error ? reject(error) : resolve()));
  });
}

async function handleJobStatus(centerId, data) {
  if (!data?.jobId || !data?.status) return;
  // Required lazily to avoid a circular require: printerService calls into
  // mqttService.publishJob(), and mqttService calls back into printerService
  // here — neither module needs the other at load time, only at call time.
  const { completePrinterJob, updatePrinterJobProgress } = require('./printerService');
  try {
    if (['completed', 'failed', 'cancelled'].includes(data.status)) {
      await completePrinterJob({ centerId, jobId: data.jobId, actorId: data.actorId || null, status: data.status, error: data.error || '' });
    } else {
      const progress = Number.isFinite(Number(data.progress)) ? Number(data.progress) : 50;
      await updatePrinterJobProgress({ centerId, jobId: data.jobId, progress, status: data.status || 'printing' });
    }
  } catch (error) {
    console.error(`Could not apply agent status for job ${data.jobId}:`, error.message);
  }
}

async function handlePrinterInfo(centerId, data) {
  const printers = Array.isArray(data?.printers) ? data.printers : [];
  for (const info of printers) {
    if (!info?.name) continue;
    const printer = await Printer.findOneAndUpdate(
      { centerId, name: info.name, connection: 'agent' },
      {
        $set: {
          systemName: info.systemName || info.name,
          status: info.status || 'ready',
          paper: info.paper || 'A4',
          enabled: true,
          lastHeartbeatAt: new Date(),
        },
        $setOnInsert: { centerId, name: info.name, connection: 'agent', type: 'system' },
      },
      { upsert: true, new: true },
    );
    emitToCenter(centerId, 'printer:status', printer.toObject());
  }
}

async function handleAgentPresence(centerId, data) {
  const online = data?.status === 'online';
  const result = await Printer.updateMany(
    { centerId, connection: 'agent' },
    { $set: { status: online ? 'ready' : 'offline', enabled: online ? true : true } },
  );
  if (result.matchedCount) {
    const printers = await Printer.find({ centerId, connection: 'agent' });
    printers.forEach((printer) => emitToCenter(centerId, 'printer:status', printer.toObject()));
  }
}

function isAgentOnline() {
  return Boolean(client?.connected);
}

module.exports = { initializeMqtt, isEnabled, publishJob, publishControl, isAgentOnline };
