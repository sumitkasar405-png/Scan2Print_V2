const fs = require('fs/promises');
const crypto = require('crypto');
const ApiError = require('../utils/apiError');

const TAGS = Object.freeze({
  operationAttributes: 0x01,
  jobAttributes: 0x02,
  endOfAttributes: 0x03,
  integer: 0x21,
  boolean: 0x22,
  enum: 0x23,
  charset: 0x47,
  naturalLanguage: 0x48,
  uri: 0x45,
  nameWithoutLanguage: 0x42,
  keyword: 0x44,
  mimeMediaType: 0x49,
});

const mediaByPaperSize = Object.freeze({
  A4: 'iso_a4_210x297mm',
  A3: 'iso_a3_297x420mm',
  Letter: 'na_letter_8.5x11in',
  Legal: 'na_legal_8.5x14in',
});

function toTransportUrl(ippUrl) {
  let parsed;
  try {
    parsed = new URL(ippUrl);
  } catch (error) {
    throw new ApiError(400, 'The IPP printer URL is invalid.');
  }
  if (parsed.protocol === 'ipp:') parsed.protocol = 'http:';
  if (parsed.protocol === 'ipps:') parsed.protocol = 'https:';
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new ApiError(400, 'The IPP printer URL must use ipp, ipps, http, or https.');
  }
  return parsed;
}

function textAttribute(tag, name, value) {
  const nameBuffer = Buffer.from(name, 'utf8');
  const valueBuffer = Buffer.from(String(value), 'utf8');
  const result = Buffer.alloc(5 + nameBuffer.length + valueBuffer.length);
  result[0] = tag;
  result.writeUInt16BE(nameBuffer.length, 1);
  nameBuffer.copy(result, 3);
  result.writeUInt16BE(valueBuffer.length, 3 + nameBuffer.length);
  valueBuffer.copy(result, 5 + nameBuffer.length);
  return result;
}

function numberAttribute(tag, name, value) {
  const nameBuffer = Buffer.from(name, 'utf8');
  const result = Buffer.alloc(9 + nameBuffer.length);
  result[0] = tag;
  result.writeUInt16BE(nameBuffer.length, 1);
  nameBuffer.copy(result, 3);
  result.writeUInt16BE(4, 3 + nameBuffer.length);
  result.writeInt32BE(Number(value), 5 + nameBuffer.length);
  return result;
}

function buildRequest(operationId, requestId, printerUrl, attributes, document = null) {
  const header = Buffer.alloc(8);
  header.writeUInt16BE(0x0200, 0);
  header.writeUInt16BE(operationId, 2);
  header.writeUInt32BE(requestId, 4);
  const operationAttributes = [
    Buffer.from([TAGS.operationAttributes]),
    textAttribute(TAGS.charset, 'attributes-charset', 'utf-8'),
    textAttribute(TAGS.naturalLanguage, 'attributes-natural-language', 'en'),
    textAttribute(TAGS.uri, 'printer-uri', printerUrl),
    ...attributes,
  ];
  const body = [header, ...operationAttributes, Buffer.from([TAGS.endOfAttributes])];
  if (document) body.push(document);
  return Buffer.concat(body);
}

function parseIppResponse(buffer) {
  if (!buffer || buffer.length < 8) throw new ApiError(502, 'The IPP printer returned an invalid response.');
  const statusCode = buffer.readUInt16BE(2);
  if (statusCode >= 0x0100) throw new ApiError(502, `The IPP printer rejected the request (status 0x${statusCode.toString(16)}).`);

  let offset = 8;
  let currentName = '';
  let jobId = '';
  const attributes = {};
  while (offset < buffer.length) {
    const tag = buffer[offset];
    offset += 1;
    if (tag <= TAGS.endOfAttributes) {
      currentName = '';
      continue;
    }
    if (offset + 4 > buffer.length) break;
    const nameLength = buffer.readUInt16BE(offset);
    offset += 2;
    if (offset + nameLength + 2 > buffer.length) break;
    if (nameLength > 0) currentName = buffer.subarray(offset, offset + nameLength).toString('utf8');
    offset += nameLength;
    const valueLength = buffer.readUInt16BE(offset);
    offset += 2;
    if (offset + valueLength > buffer.length) break;
    const value = buffer.subarray(offset, offset + valueLength);
    offset += valueLength;
    if (currentName) {
      attributes[currentName] = (tag === TAGS.integer || tag === TAGS.enum) && value.length === 4
        ? value.readInt32BE(0)
        : value.toString('utf8');
    }
    if (currentName === 'job-id' && (tag === TAGS.integer || tag === TAGS.enum) && value.length === 4) {
      jobId = String(value.readInt32BE(0));
    }
  }
  return { statusCode, jobId, attributes };
}

async function requestIpp(ippUrl, operationId, attributes, document = null) {
  const target = toTransportUrl(ippUrl);
  const requestId = crypto.randomInt(1, 0x7fffffff);
  const body = buildRequest(operationId, requestId, ippUrl, attributes, document);
  let response;
  try {
    response = await fetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/ipp', accept: 'application/ipp' },
      body,
      signal: AbortSignal.timeout(30_000),
    });
  } catch (error) {
    throw new ApiError(502, `Unable to connect to the IPP printer: ${error.message}`);
  }
  if (!response.ok) throw new ApiError(502, `The IPP printer returned HTTP ${response.status}.`);
  return parseIppResponse(Buffer.from(await response.arrayBuffer()));
}

async function probeIppPrinter(ippUrl) {
  await requestIpp(ippUrl, 0x000b, [
    textAttribute(TAGS.keyword, 'requested-attributes', 'printer-state'),
    textAttribute(TAGS.keyword, '', 'printer-state-reasons'),
  ]);
  return true;
}

async function getIppJobState(ippUrl, jobId) {
  const result = await requestIpp(ippUrl, 0x0009, [
    numberAttribute(TAGS.integer, 'job-id', Number(jobId)),
    textAttribute(TAGS.keyword, 'requested-attributes', 'job-state'),
  ]);
  const jobState = Number(result.attributes['job-state']);
  return Number.isInteger(jobState) ? jobState : null;
}

async function pauseIppPrinter(ippUrl) {
  await requestIpp(ippUrl, 0x0010, [textAttribute(TAGS.nameWithoutLanguage, 'requesting-user-name', 'scan2print')]);
}

async function resumeIppPrinter(ippUrl) {
  await requestIpp(ippUrl, 0x0011, [textAttribute(TAGS.nameWithoutLanguage, 'requesting-user-name', 'scan2print')]);
}

async function cancelIppJob(ippUrl, jobId) {
  await requestIpp(ippUrl, 0x0008, [
    textAttribute(TAGS.nameWithoutLanguage, 'requesting-user-name', 'scan2print'),
    numberAttribute(TAGS.integer, 'job-id', Number(jobId)),
  ]);
}

async function submitIppPrintJob(printer, upload) {
  if (!printer.ippUrl) throw new ApiError(400, 'An IPP URL is required for this printer.');
  if (!upload.filePath) throw new ApiError(400, 'The document file is unavailable for printing.');
  const document = await fs.readFile(upload.filePath);
  const jobAttributes = [
    Buffer.from([TAGS.jobAttributes]),
    textAttribute(TAGS.nameWithoutLanguage, 'requesting-user-name', 'scan2print'),
    textAttribute(TAGS.mimeMediaType, 'document-format', upload.mimeType || 'application/octet-stream'),
    numberAttribute(TAGS.integer, 'copies', Math.max(1, Number(upload.copies) || 1)),
    textAttribute(TAGS.keyword, 'sides', upload.printSide === 'double' ? 'two-sided-long-edge' : 'one-sided'),
    textAttribute(TAGS.keyword, 'print-color-mode', upload.colorMode === 'color' ? 'color' : 'monochrome'),
  ];
  if (mediaByPaperSize[upload.paperSize]) jobAttributes.push(textAttribute(TAGS.keyword, 'media', mediaByPaperSize[upload.paperSize]));
  if (upload.orientation === 'portrait') jobAttributes.push(numberAttribute(TAGS.enum, 'orientation-requested', 3));
  if (upload.orientation === 'landscape') jobAttributes.push(numberAttribute(TAGS.enum, 'orientation-requested', 4));
  const result = await requestIpp(printer.ippUrl, 0x0002, jobAttributes, document);
  return { externalJobId: result.jobId ? `ipp-${result.jobId}` : 'ipp-submitted', systemJobId: '' };
}

module.exports = { probeIppPrinter, getIppJobState, pauseIppPrinter, resumeIppPrinter, cancelIppJob, submitIppPrintJob };
