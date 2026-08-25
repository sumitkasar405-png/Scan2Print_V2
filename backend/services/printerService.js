const { execFile } = require('child_process');
const { promisify } = require('util');
const fs = require('fs/promises');
const path = require('path');
const { randomUUID } = require('crypto');
const PDFDocument = require('pdfkit');
const Printer = require('../models/Printer');
const PrinterJob = require('../models/PrinterJob');
const PrintRequest = require('../models/PrintRequest');
const PrintCenter = require('../models/PrintCenter');
const PendingQueue = require('../models/PendingQueue');
const { emitToCenter } = require('./socketService');
const { transitionUpload, publishUploadTransition } = require('./printWorkflowService');
const { recordActivity, notifyCenter } = require('./auditService');
const { isPrintableFile } = require('../utils/files');
const { probeIppPrinter, getIppJobState, pauseIppPrinter, resumeIppPrinter, cancelIppJob, submitIppPrintJob } = require('./ippService');
const { emitRefreshEvents } = require('./realtimeService');
const { uploadsRoot } = require('../utils/uploadPaths');
const ApiError = require('../utils/apiError');

const execFileAsync = promisify(execFile);
const safePs = (value) => String(value).replace(/'/g, "''");
let windowsPrinterApi = null;
if (process.platform === 'win32') {
  try { windowsPrinterApi = require('pdf-to-printer'); } catch (error) { console.error('pdf-to-printer is unavailable:', error.message); }
}

async function detectSystemPrinters() {
  if (process.platform === 'win32') {
    const script = "$default=(Get-CimInstance Win32_Printer | Where-Object {$_.Default} | Select-Object -First 1 -ExpandProperty Name); Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus,Shared,@{Name='IsDefault';Expression={$_.Name -eq $default}} | ConvertTo-Json -Compress";
    try {
      const [{ stdout }, libraryPrinters] = await Promise.all([
        execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 10000 }),
        windowsPrinterApi?.getPrinters?.().catch(() => []) || Promise.resolve([]),
      ]);
      const parsed = JSON.parse(stdout || '[]');
      const libraryByName = new Map(libraryPrinters.map((printer) => [printer.name, printer]));
      return (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean).map((printer) => ({
        name: printer.Name, systemName: printer.Name, driver: printer.DriverName || '', port: printer.PortName || '',
        paper: libraryByName.get(printer.Name)?.paperSizes?.[0] || 'A4',
        status: normalizeSystemStatus(printer.PrinterStatus), connection: 'system', isDefault: Boolean(printer.IsDefault),
      }));
    } catch (error) { return []; }
  }
  try {
    const { stdout } = await execFileAsync('lpstat', ['-p'], { timeout: 10000 });
    return stdout.split(/\r?\n/).filter((line) => line.startsWith('printer ')).map((line) => {
      const name = line.split(/\s+/)[1];
      return { name, systemName: name, driver: '', port: '', status: /disabled/i.test(line) ? 'offline' : 'ready', connection: 'system' };
    });
  } catch (error) { return []; }
}

function normalizeSystemStatus(status) {
  const value = String(status || '').toLowerCase();
  if (value.includes('normal') || value.includes('ready') || value.includes('idle')) return 'ready';
  if (value.includes('print')) return 'printing';
  if (value.includes('pause')) return 'paused';
  if (value.includes('error') || value.includes('offline')) return 'offline';
  return 'unknown';
}

async function autoDetectForCenter(centerId) {
  const systemPrinters = await detectSystemPrinters();
  const records = [];
  for (const printer of systemPrinters) {
    const record = await Printer.findOneAndUpdate(
      { centerId, systemName: printer.systemName },
      { $set: { ...printer, centerId, lastHeartbeatAt: new Date(), enabled: true } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    records.push(record);
  }
  return records;
}

async function heartbeatPrinter(printer) {
  let nextStatus = printer.status;
  let error = '';
  if (printer.connection === 'ipp' && printer.ippUrl) {
    try { await probeIppPrinter(printer.ippUrl); nextStatus = printer.status === 'printing' ? 'printing' : 'ready'; }
    catch (requestError) { nextStatus = 'offline'; error = requestError.message; }
  } else if (printer.connection === 'system') {
    const detected = (await detectSystemPrinters()).find((item) => item.systemName === printer.systemName);
    nextStatus = detected?.status || 'offline';
  }
  printer.status = nextStatus;
  printer.error = error;
  printer.lastHeartbeatAt = new Date();
  await printer.save();
  emitToCenter(printer.centerId, 'printer:status', printer.toObject());
  emitRefreshEvents(printer.centerId, 'printer.status', { printerId: String(printer._id), status: printer.status });
  return printer;
}

async function cupsJobIds(printer, completed = false) {
  if (process.platform === 'win32' || !printer.systemName) return null;
  try {
    const args = completed ? ['-W', 'completed', '-o', printer.systemName] : ['-o', printer.systemName];
    const { stdout } = await execFileAsync('lpstat', args, { timeout: 10000 });
    return new Set((stdout.match(/^[^\s]+-\d+/gm) || []).map((value) => value.trim()));
  } catch (error) {
    return null;
  }
}

async function windowsPrintJobs(printerName) {
  if (process.platform !== 'win32' || !printerName) return [];
  const script = `Get-PrintJob -PrinterName '${safePs(printerName)}' -ErrorAction SilentlyContinue | Select-Object JobIdentifier,JobStatus,SubmittedTime,DocumentName | ConvertTo-Json -Compress`;
  try {
    const { stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 10000 });
    const parsed = JSON.parse(stdout || '[]');
    return (Array.isArray(parsed) ? parsed : [parsed]).filter(Boolean);
  } catch (error) {
    return [];
  }
}

function windowsJobIdentifier(printerName, job) {
  const id = Number(job?.JobIdentifier);
  return Number.isInteger(id) && id >= 0 ? `${printerName}-${id}` : '';
}

function windowsJobIsFailed(job) {
  return /error|offline|blocked|paper|deleted/i.test(String(job?.JobStatus || ''));
}

/**
 * CUPS retains terminal jobs and exposes their IDs, so those jobs can be
 * safely finalized without guessing from a process exit.  Windows jobs are
 * reconciled against the local spooler after pdf-to-printer submits them.
 */
async function reconcilePrinterJobs(printer) {
  if (printer.connection === 'ipp' && printer.ippUrl) {
    const jobs = await PrinterJob.find({ printerId: printer._id, status: { $in: ['queued', 'printing', 'paused'] }, externalJobId: /^ipp-\d+$/ });
    const settled = [];
    for (const job of jobs) {
      const jobId = job.externalJobId.slice(4);
      try {
        const state = await getIppJobState(printer.ippUrl, jobId);
        if (state === 9) settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'completed' }));
        if (state === 7) settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'cancelled', error: 'Cancelled by printer.' }));
        if (state === 8) settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'failed', error: 'Aborted by printer.' }));
      } catch (error) {
        console.error(`Unable to reconcile IPP printer job ${job._id}:`, error.message);
      }
    }
    return settled;
  }
  if (process.platform === 'win32') {
    const jobs = await PrinterJob.find({ printerId: printer._id, status: { $in: ['queued', 'printing', 'paused'] } });
    const activeJobs = await windowsPrintJobs(printer.systemName || printer.name);
    const activeById = new Map(activeJobs.map((item) => [windowsJobIdentifier(printer.systemName || printer.name, item), item]));
    const settled = [];
    for (const job of jobs) {
      const spoolerJob = job.systemJobId ? activeById.get(job.systemJobId) : null;
      try {
        if (spoolerJob) {
          job.spoolerSeen = true;
          if (windowsJobIsFailed(spoolerJob)) {
            await job.save();
            settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'failed', error: `Windows spooler reported ${spoolerJob.JobStatus}.` }));
          } else {
            await job.save();
          }
        } else if (job.spoolerSeen) {
          settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'completed' }));
        }
      } catch (error) {
        console.error(`Unable to reconcile Windows printer job ${job._id}:`, error.message);
      }
    }
    return settled;
  }
  const completedIds = await cupsJobIds(printer, true);
  if (!completedIds) return [];
  const jobs = await PrinterJob.find({ printerId: printer._id, status: { $in: ['queued', 'printing'] }, systemJobId: { $ne: '' } });
  const settled = [];
  for (const job of jobs) {
    if (!completedIds.has(job.systemJobId)) continue;
    try {
      settled.push(await completePrinterJob({ centerId: printer.centerId, jobId: job._id, actorId: job.requestedBy, status: 'completed' }));
    } catch (error) {
      console.error(`Unable to reconcile printer job ${job._id}:`, error.message);
    }
  }
  return settled;
}

async function sendToSystemSpooler(printer, upload, job) {
  if (!upload?.filePath) throw new ApiError(400, 'The document file is unavailable for printing.');
  if (printer.connection === 'agent') {
    // The printer is only reachable through a shop-local Print Agent over
    // MQTT — this process has no direct OS access to it. Hand the job off
    // and let handleJobStatus() in mqttService.js finish it later once the
    // agent reports back.
    if (!job || !upload._id) throw new ApiError(501, 'Test prints are not yet supported for agent-connected printers. Send a real customer document to verify the connection.');
    const { publishJob } = require('./mqttService');
    return publishJob(String(printer.centerId), { job, printer, upload });
  }
  if (printer.connection === 'ipp' && printer.ippUrl) return submitIppPrintJob(printer, upload);
  if (process.platform === 'win32') {
    const printerName = printer.systemName || printer.name;
    const before = await windowsPrintJobs(printerName);
    const beforeIds = new Set(before.map((job) => windowsJobIdentifier(printerName, job)));
    const extension = path.extname(upload.filePath).toLowerCase();
    if (windowsPrinterApi && ['.pdf', '.png', '.jpg', '.jpeg'].includes(extension)) {
      await windowsPrinterApi.print(upload.filePath, {
        printer: printerName,
        copies: upload.copies,
        paperSize: upload.paperSize,
        orientation: upload.orientation === 'auto' ? undefined : upload.orientation,
        monochrome: upload.colorMode === 'black-white',
        side: upload.printSide === 'double' ? 'duplexlong' : 'simplex',
        silent: true,
      });
    } else {
      // Office files are handed to their installed native application. PDF
      // and image files always use pdf-to-printer above for direct spooler
      // submission without a browser dialog.
      const script = `Start-Process -FilePath '${safePs(upload.filePath)}' -Verb PrintTo -ArgumentList '${safePs(printerName)}' -PassThru | Select-Object -ExpandProperty Id`;
      await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000 });
    }

    let submitted = null;
    for (let attempt = 0; attempt < 10 && !submitted; attempt += 1) {
      const after = await windowsPrintJobs(printerName);
      submitted = after.find((job) => !beforeIds.has(windowsJobIdentifier(printerName, job))) || null;
      if (!submitted) await new Promise((resolve) => setTimeout(resolve, 200));
    }
    const systemJobId = submitted ? windowsJobIdentifier(printerName, submitted) : '';
    return { externalJobId: `windows-${randomUUID()}`, systemJobId, spoolerSeen: Boolean(submitted), completionConfirmed: !submitted };
  }
  const args = [];
  if (printer.systemName || printer.name) args.push('-d', printer.systemName || printer.name);
  args.push('-n', String(upload.copies));
  if (upload.printSide === 'double') args.push('-o', 'sides=two-sided-long-edge');
  if (upload.colorMode === 'black-white') args.push('-o', 'ColorModel=Gray');
  if (upload.paperSize) args.push('-o', `media=${upload.paperSize}`);
  if (upload.orientation === 'landscape') args.push('-o', 'orientation-requested=4');
  if (upload.orientation === 'portrait') args.push('-o', 'orientation-requested=3');
  args.push(upload.filePath);
  const { stdout } = await execFileAsync('lp', args, { timeout: 30000 });
  const externalJobId = String(stdout).trim();
  const systemJobId = externalJobId.match(/request id is\s+([^\s]+)/i)?.[1] || '';
  return { externalJobId, systemJobId };
}

async function releasePrinterReservation(printer, status) {
  await Printer.updateOne(
    { _id: printer._id, queueDepth: { $gt: 0 } },
    { $set: { status }, $inc: { queueDepth: -1 } },
  );
}

async function startPrinterJob({ centerId, uploadId, printerId, actorId }) {
  const [printer, request] = await Promise.all([Printer.findOne({ _id: printerId, centerId }), PrintRequest.findOne({ _id: uploadId, centerId })]);
  if (!printer) throw new ApiError(404, 'Printer not found.');
  if (!request) throw new ApiError(404, 'Print request not found.');
  if (!isPrintableFile(request.extension)) throw new ApiError(415, 'ZIP archives can be downloaded but cannot be sent directly to a printer.');
  if (!['pending', 'failed'].includes(request.status)) throw new ApiError(409, 'Only pending requests can be sent to a printer.');
  if (!printer.enabled || !['ready', 'unknown'].includes(printer.status)) throw new ApiError(409, `Printer is ${printer.status}.`);

  const reservedPrinter = await Printer.findOneAndUpdate(
    { _id: printer._id, centerId, enabled: true, status: { $in: ['ready', 'unknown'] } },
    { $set: { status: 'printing', error: '' }, $inc: { queueDepth: 1 } },
    { returnDocument: 'after' },
  );
  if (!reservedPrinter) throw new ApiError(409, 'The printer is no longer ready to accept a job.');

  let job;
  let upload;
  try {
    job = await PrinterJob.create({
      centerId,
      uploadId,
      printerId,
      requestedBy: actorId,
      options: { copies: request.copies, colorMode: request.colorMode, paperSize: request.paperSize, printSide: request.printSide },
    });
    const previous = await PrintRequest.findOneAndUpdate(
      { _id: uploadId, centerId, status: { $in: ['pending', 'failed'] } },
      {
        $set: {
          status: 'printing',
          printStartedAt: new Date(),
          printerJobId: job._id,
          printerId: reservedPrinter._id,
          printerName: reservedPrinter.name,
          printedBy: String(actorId),
          completedAt: null,
          deleteAt: null,
        },
      },
      { new: false },
    );
    if (!previous) {
      await PrinterJob.deleteOne({ _id: job._id });
      job = null;
      await releasePrinterReservation(reservedPrinter, printer.status);
      const existing = await PrintRequest.findOne({ _id: uploadId, centerId }).select('status');
      if (!existing) throw new ApiError(404, 'Print request not found.');
      throw new ApiError(409, 'This print request is no longer available for printing.');
    }
    upload = await PrintRequest.findById(uploadId);
    await PendingQueue.deleteOne({ uploadId: upload._id });
    job.status = 'printing';
    job.startedAt = new Date();
    await job.save();
    await publishUploadTransition({ upload, previousStatus: previous.status, status: 'printing', actorId });
    emitToCenter(centerId, 'printer:job', job.toObject());

    const spoolerResult = await sendToSystemSpooler(printer, upload, job);
    job.externalJobId = spoolerResult.externalJobId;
    job.systemJobId = spoolerResult.systemJobId;
    job.spoolerSeen = Boolean(spoolerResult.spoolerSeen);
    await job.save();
    await recordActivity({ centerId, actorId, type: 'printer.submitted', message: `Print request ${upload.requestId} was accepted by ${printer.name}.`, metadata: { printerJobId: String(job._id) } });
    // When Windows completes a tiny job before it can be read back from the
    // spooler, pdf-to-printer has still confirmed successful native dispatch.
    // Finalize that real submission asynchronously after the printing event
    // has reached every connected dashboard.
    if (spoolerResult.completionConfirmed) {
      setTimeout(() => completePrinterJob({ centerId, jobId: job._id, actorId, status: 'completed' })
        .catch((error) => console.error(`Unable to finalize Windows printer job ${job._id}:`, error.message)), 250).unref();
    }
    return job;
  } catch (error) {
    if (!upload || !job) {
      await releasePrinterReservation(reservedPrinter, printer.status).catch(() => undefined);
      throw error;
    }
    job.status = 'failed'; job.error = error.message; await job.save();
    await Printer.updateOne({ _id: reservedPrinter._id }, { $set: { status: 'error', error: error.message }, $inc: { queueDepth: -1 } });
    const currentUpload = await PrintRequest.findById(upload._id);
    if (currentUpload?.status === 'printing') await transitionUpload({ upload: currentUpload, status: 'failed', actorId, printer: reservedPrinter, reason: error.message });
    await notifyCenter({ centerId, type: 'printer', title: 'Printer error', message: `${reservedPrinter.name} could not accept ${upload.requestId}: ${error.message}`, metadata: { printerId: String(reservedPrinter._id), jobId: String(job._id) } });
    emitToCenter(centerId, 'printer:error', { printerId: String(reservedPrinter._id), jobId: String(job._id), error: error.message });
    throw error instanceof ApiError ? error : new ApiError(502, `Printer rejected the job: ${error.message}`);
  }
}

async function completePrinterJob({ centerId, jobId, actorId, status = 'completed', error = '' }) {
  const job = await PrinterJob.findOne({ _id: jobId, centerId });
  if (!job) throw new ApiError(404, 'Printer job not found.');
  if (['completed', 'failed', 'cancelled'].includes(job.status)) return job;
  const [printer, upload] = await Promise.all([Printer.findById(job.printerId), PrintRequest.findById(job.uploadId)]);
  if (!printer || !upload) throw new ApiError(404, 'Associated printer or print request was removed.');
  if (status === 'completed') {
    job.status = 'completed'; job.progress = 100; job.completedAt = new Date();
    await transitionUpload({ upload, status: 'completed', actorId, printer });
  } else {
    job.status = status; job.error = error;
    await transitionUpload({ upload, status: status === 'cancelled' ? 'pending' : 'failed', actorId, printer, reason: error });
  }
  printer.status = 'ready'; printer.queueDepth = Math.max(0, printer.queueDepth - 1);
  await Promise.all([job.save(), printer.save()]);
  emitToCenter(centerId, 'printer:job', job.toObject());
  emitToCenter(centerId, 'printer:status', printer.toObject());
  emitRefreshEvents(centerId, 'printer.completed', { printerId: String(printer._id), printerJobId: String(job._id), status: job.status });
  return job;
}

async function updatePrinterJobProgress({ centerId, jobId, progress, status = 'printing' }) {
  const job = await PrinterJob.findOne({ _id: jobId, centerId });
  if (!job) throw new ApiError(404, 'Printer job not found.');
  if (!['queued', 'printing', 'paused'].includes(job.status)) throw new ApiError(409, 'Only active printer jobs can report progress.');
  const numericProgress = Number(progress);
  if (!Number.isFinite(numericProgress) || numericProgress < 0 || numericProgress >= 100) throw new ApiError(400, 'Progress must be a number from 0 through 99.');
  if (!['queued', 'printing', 'paused'].includes(status)) throw new ApiError(400, 'Invalid active printer job status.');
  job.status = status;
  job.progress = Math.max(job.progress, Math.round(numericProgress));
  if (job.status === 'printing' && !job.startedAt) job.startedAt = new Date();
  await job.save();
  emitToCenter(centerId, 'printer:job', job.toObject());
  return job;
}

async function runPowerShell(script) {
  return execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { windowsHide: true, timeout: 30000 });
}

async function runPrinterCommand(printer, action, job = null) {
  const printerName = printer.systemName || printer.name;
  if (printer.connection === 'agent') {
    // No OS access from this process — ask the shop's local agent to carry
    // out the action and to report the result back over MQTT status/etc.
    const { publishControl } = require('./mqttService');
    return publishControl(String(printer.centerId), { action, printerId: printer._id, job });
  }
  if (printer.connection === 'ipp' && printer.ippUrl) {
    if (action === 'pause') return pauseIppPrinter(printer.ippUrl);
    if (action === 'resume' || action === 'restart') return resumeIppPrinter(printer.ippUrl);
    if (action === 'cancel') {
      const jobId = String(job?.externalJobId || '').match(/^ipp-(\d+)$/)?.[1];
      if (!jobId) throw new ApiError(409, 'The IPP printer job identifier is unavailable.');
      return cancelIppJob(printer.ippUrl, jobId);
    }
    throw new ApiError(400, 'Unsupported IPP printer action.');
  }
  if (!printerName) throw new ApiError(409, 'A system printer name is required for this action.');
  if (process.platform === 'win32') {
    if (action === 'pause') {
      await runPowerShell(`Get-PrintJob -PrinterName '${safePs(printerName)}' -ErrorAction Stop | Suspend-PrintJob -ErrorAction Stop`);
      return;
    }
    if (action === 'resume') {
      await runPowerShell(`Get-PrintJob -PrinterName '${safePs(printerName)}' -ErrorAction Stop | Resume-PrintJob -ErrorAction Stop`);
      return;
    }
    if (action === 'cancel') {
      const match = String(job?.systemJobId || '').match(/(\d+)$/);
      if (!match) throw new ApiError(409, 'This Windows print job cannot be cancelled because the spooler job ID is unavailable.');
      await runPowerShell(`Remove-PrintJob -PrinterName '${safePs(printerName)}' -ID ${match[1]} -ErrorAction Stop`);
      return;
    }
    if (action === 'restart') {
      await runPowerShell("Restart-Service -Name Spooler -Force -ErrorAction Stop");
      return;
    }
    throw new ApiError(400, 'Unsupported printer action.');
  }

  if (action === 'pause') await execFileAsync('cupsdisable', [printerName], { timeout: 30000 });
  else if (action === 'resume') await execFileAsync('cupsenable', [printerName], { timeout: 30000 });
  else if (action === 'cancel') {
    if (!job?.systemJobId) throw new ApiError(409, 'The spooler job ID is unavailable.');
    await execFileAsync('cancel', [job.systemJobId], { timeout: 30000 });
  } else if (action === 'restart') {
    await execFileAsync('cupsenable', [printerName], { timeout: 30000 });
  } else throw new ApiError(400, 'Unsupported printer action.');
}

async function setPrinterPaused({ centerId, printerId, paused, actorId }) {
  const printer = await Printer.findOne({ _id: printerId, centerId });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  await runPrinterCommand(printer, paused ? 'pause' : 'resume');
  printer.status = paused ? 'paused' : 'ready';
  printer.error = '';
  await Promise.all([
    printer.save(),
    PrinterJob.updateMany(
      { printerId: printer._id, status: paused ? 'printing' : 'paused' },
      { $set: { status: paused ? 'paused' : 'printing' } },
    ),
  ]);
  await recordActivity({ centerId, actorId, type: paused ? 'printer.paused' : 'printer.resumed', message: `${printer.name} was ${paused ? 'paused' : 'resumed'}.` });
  emitToCenter(centerId, 'printer:status', printer.toObject());
  return printer;
}

async function cancelPrinterJob({ centerId, jobId, actorId }) {
  const job = await PrinterJob.findOne({ _id: jobId, centerId });
  if (!job) throw new ApiError(404, 'Printer job not found.');
  if (!['queued', 'printing', 'paused'].includes(job.status)) throw new ApiError(409, 'Only active printer jobs can be cancelled.');
  const printer = await Printer.findOne({ _id: job.printerId, centerId });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  await runPrinterCommand(printer, 'cancel', job);
  return completePrinterJob({ centerId, jobId, actorId, status: 'cancelled', error: 'Cancelled by operator.' });
}

async function restartPrinter({ centerId, printerId, actorId }) {
  const printer = await Printer.findOne({ _id: printerId, centerId });
  if (!printer) throw new ApiError(404, 'Printer not found.');
  await runPrinterCommand(printer, 'restart');
  const updated = await heartbeatPrinter(printer);
  await recordActivity({ centerId, actorId, type: 'printer.restarted', message: `${updated.name} was restarted.` });
  return updated;
}

function createTestPdf(destination, printerName) {
  return new Promise((resolve, reject) => {
    const document = new PDFDocument({ size: 'A4', margin: 54 });
    const stream = require('fs').createWriteStream(destination);
    stream.on('finish', resolve);
    stream.on('error', reject);
    document.on('error', reject);
    document.pipe(stream);
    document.fontSize(22).text('Scan2Print printer test');
    document.moveDown().fontSize(12).text(`Printer: ${printerName}`);
    document.text(`Generated: ${new Date().toISOString()}`);
    document.moveDown().text('If this page printed correctly, the printer connection is ready.');
    document.end();
  });
}

async function testPrinter({ centerId, printerId, actorId }) {
  const [printer, center] = await Promise.all([Printer.findOne({ _id: printerId, centerId }), PrintCenter.findById(centerId)]);
  if (!printer || !center) throw new ApiError(404, 'Printer or print center not found.');
  if (!printer.enabled) throw new ApiError(409, 'Printer is disabled.');
  const directory = path.join(uploadsRoot, center.shopId, '_system');
  const filePath = path.join(directory, `test-${randomUUID()}.pdf`);
  await fs.mkdir(directory, { recursive: true });
  await createTestPdf(filePath, printer.name);
  try {
    const result = await sendToSystemSpooler(printer, { filePath, copies: 1, printSide: 'single', colorMode: 'black-white', paperSize: printer.paper, orientation: 'portrait' });
    await recordActivity({ centerId, actorId, type: 'printer.test_print', message: `A test page was submitted to ${printer.name}.`, metadata: result });
    return result;
  } finally {
    // Windows PrintTo launches an associated application asynchronously, so
    // retain the generated page briefly before removing this non-customer file.
    setTimeout(() => fs.unlink(filePath).catch(() => undefined), 120000).unref();
  }
}

module.exports = {
  detectSystemPrinters,
  autoDetectForCenter,
  heartbeatPrinter,
  reconcilePrinterJobs,
  startPrinterJob,
  completePrinterJob,
  updatePrinterJobProgress,
  setPrinterPaused,
  cancelPrinterJob,
  restartPrinter,
  testPrinter,
};
