const ExcelJS = require('exceljs');
const PDFDocument = require('pdfkit');
const { buildReport } = require('../services/reportService');
const asyncHandler = require('../utils/asyncHandler');
const ApiError = require('../utils/apiError');

const getReport = asyncHandler(async (req, res) => {
  const report = await buildReport(req.center._id, { from: req.query.from, to: req.query.to });
  res.json({ success: true, report });
});

const csvEscape = (value) => `"${String(value ?? '').replace(/"/g, '""')}"`;

const exportReport = asyncHandler(async (req, res) => {
  const format = String(req.query.format || 'csv').toLowerCase();
  const report = await buildReport(req.center._id, { from: req.query.from, to: req.query.to });
  const rows = [
    ['Metric', 'Value'], ['Total uploads', report.totalUploads], ['Completed jobs', report.completedJobs], ['Pending jobs', report.pendingJobs], ['Pages printed', report.totalPagesPrinted],
    [], ['Date', 'Uploads'], ...report.dailySummary.map((item) => [item.label, item.count]), [], ['Document type', 'Uploads'], ...report.documentTypeSummary.map((item) => [item.label, item.count]),
  ];
  if (format === 'csv') {
    res.type('text/csv').setHeader('Content-Disposition', 'attachment; filename="scan2print-report.csv"').send(rows.map((row) => row.map(csvEscape).join(',')).join('\n'));
    return;
  }
  if (format === 'xlsx') {
    const workbook = new ExcelJS.Workbook(); const sheet = workbook.addWorksheet('Scan2Print Report');
    rows.forEach((row) => sheet.addRow(row)); sheet.getRow(1).font = { bold: true }; sheet.columns = [{ width: 28 }, { width: 18 }];
    res.type('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet').setHeader('Content-Disposition', 'attachment; filename="scan2print-report.xlsx"');
    await workbook.xlsx.write(res); res.end(); return;
  }
  if (format === 'pdf') {
    res.type('application/pdf').setHeader('Content-Disposition', 'attachment; filename="scan2print-report.pdf"');
    const document = new PDFDocument({ margin: 48 }); document.pipe(res); document.fontSize(20).text('Scan2Print report'); document.moveDown();
    rows.forEach((row) => { if (!row.length) document.moveDown(0.5); else document.fontSize(10).text(row.join('  |  ')); }); document.end(); return;
  }
  throw new ApiError(400, 'Export format must be csv, xlsx, or pdf.');
});

module.exports = { getReport, exportReport };
