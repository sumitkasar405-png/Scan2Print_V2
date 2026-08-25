const PrintRequest = require('../models/PrintRequest');
const Report = require('../models/Report');
const PrintCenter = require('../models/PrintCenter');
const { getCenterStorageBytes } = require('./storageService');

function periodStart(date, period) {
  const value = new Date(date);
  value.setHours(0, 0, 0, 0);
  if (period === 'weekly') value.setDate(value.getDate() - ((value.getDay() + 6) % 7));
  if (period === 'monthly') value.setDate(1);
  if (period === 'yearly') { value.setMonth(0, 1); }
  return value;
}

async function dashboardSummary(centerId) {
  const today = periodStart(new Date(), 'daily');
  const [statusCounts, todayCompleted, center] = await Promise.all([
    PrintRequest.aggregate([{ $match: { centerId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
    PrintRequest.countDocuments({ centerId, status: 'completed', completedAt: { $gte: today } }),
    PrintCenter.findById(centerId).select('shopId').lean(),
  ]);
  const storageBytes = center?.shopId ? await getCenterStorageBytes(center.shopId) : 0;
  const counts = Object.fromEntries(statusCounts.map((entry) => [entry._id, entry.count]));
  return {
    totalUploads: statusCounts.reduce((sum, entry) => sum + entry.count, 0), newRequests: counts.new || 0,
    pendingRequests: counts.pending || 0, printingRequests: counts.printing || 0,
    completedRequests: counts.completed || 0, completedToday: todayCompleted, storageBytes,
  };
}

async function buildReport(centerId, { from, to } = {}) {
  const match = { centerId };
  if (from || to) match.createdAt = {};
  if (from) match.createdAt.$gte = new Date(from);
  if (to) match.createdAt.$lte = new Date(to);
  const [overview] = await PrintRequest.aggregate([
    { $match: match },
    { $group: {
      _id: null, totalUploads: { $sum: 1 }, completedJobs: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } },
      pendingJobs: { $sum: { $cond: [{ $in: ['$status', ['new', 'pending', 'printing']] }, 1, 0] } },
      totalPagesPrinted: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, { $multiply: [{ $ifNull: ['$pages', 0] }, '$copies'] }, 0] } },
    } },
  ]);
  const [daily, fileTypes, printTypes] = await Promise.all([
    PrintRequest.aggregate([{ $match: match }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }]),
    PrintRequest.aggregate([{ $match: match }, { $group: { _id: '$extension', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
    PrintRequest.aggregate([{ $match: match }, { $group: { _id: '$colorMode', count: { $sum: 1 } } }, { $sort: { count: -1 } }]),
  ]);
  return {
    ...(overview || { totalUploads: 0, completedJobs: 0, pendingJobs: 0, totalPagesPrinted: 0 }),
    dailySummary: daily.map((item) => ({ label: item._id, count: item.count })),
    documentTypeSummary: fileTypes.map((item) => ({ label: String(item._id || 'unknown').replace('.', '').toUpperCase(), count: item.count })),
    printTypeSummary: printTypes.map((item) => ({ label: item._id === 'color' ? 'Color' : 'Black & White', count: item.count })),
  };
}

async function snapshotDailyReport(centerId, completedAt) {
  return snapshotReport(centerId, completedAt, 'daily');
}

function nextPeriodStart(start, period) {
  const end = new Date(start);
  if (period === 'daily') end.setDate(end.getDate() + 1);
  if (period === 'weekly') end.setDate(end.getDate() + 7);
  if (period === 'monthly') end.setMonth(end.getMonth() + 1);
  if (period === 'yearly') end.setFullYear(end.getFullYear() + 1);
  return end;
}

async function snapshotReport(centerId, completedAt, period) {
  const start = periodStart(completedAt, period);
  const end = nextPeriodStart(start, period);
  const totals = await buildReport(centerId, { from: start, to: new Date(end.getTime() - 1) });
  return Report.findOneAndUpdate(
    { centerId, period, periodStart: start },
    { $set: { totals } },
    { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
  );
}

async function snapshotReports(centerId, completedAt) {
  return Promise.all(['daily', 'weekly', 'monthly', 'yearly'].map((period) => snapshotReport(centerId, completedAt, period)));
}

module.exports = { dashboardSummary, buildReport, snapshotDailyReport, snapshotReport, snapshotReports };
