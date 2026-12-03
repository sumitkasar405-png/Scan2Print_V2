const bcrypt = require('bcryptjs');
const User = require('../models/User');
const ActivityLog = require('../models/ActivityLog');
const AuditLog = require('../models/AuditLog');
const { randomUUID } = require('crypto');
const { serializeCenter } = require('../utils/serializers');
const { recordAudit } = require('../services/auditService');
const ApiError = require('../utils/apiError');
const asyncHandler = require('../utils/asyncHandler');

function canManageUsers(user) { return ['owner', 'admin'].includes(user.role); }

const listUsers = asyncHandler(async (req, res) => {
  if (!canManageUsers(req.user)) throw new ApiError(403, 'Only an owner can manage users.');
  const users = await User.find({ printCenterId: req.center._id }).select('-password').sort({ createdAt: -1 });
  res.json({ success: true, users: users.map((user) => ({ id: String(user._id), fullName: user.fullName, username: user.username, email: user.email, mobile: user.mobile, role: user.role, active: user.active, createdAt: user.createdAt })) });
});

const createUser = asyncHandler(async (req, res) => {
  if (!canManageUsers(req.user)) throw new ApiError(403, 'Only an owner can manage users.');
  const { fullName, username, email, mobile, password, role = 'operator' } = req.body;
  if (![fullName, username, email, mobile, password].every((value) => String(value || '').trim())) throw new ApiError(400, 'All user fields are required.');
  if (!['manager', 'operator'].includes(role)) throw new ApiError(400, 'Invalid user role.');
  const user = await User.create({
    fullName: String(fullName).trim(), username: String(username).trim(), email: String(email).trim().toLowerCase(), mobile: String(mobile).trim(),
    password: await bcrypt.hash(String(password), Number(process.env.BCRYPT_ROUNDS || 12)), printCenterName: req.center.name, address: req.center.address || '',
    centerCode: `USR-${randomUUID().slice(0, 8).toUpperCase()}`, uploadUrl: req.center.uploadUrl, role, printCenterId: req.center._id,
  });
  await recordAudit(req, { centerId: req.center._id, action: 'user.created', entityType: 'User', entityId: user._id, after: { role: user.role, email: user.email } });
  res.status(201).json({ success: true, user: { id: String(user._id), fullName: user.fullName, username: user.username, email: user.email, mobile: user.mobile, role: user.role, active: user.active } });
});

const updateUser = asyncHandler(async (req, res) => {
  if (!canManageUsers(req.user)) throw new ApiError(403, 'Only an owner can manage users.');
  const user = await User.findOne({ _id: req.params.id, printCenterId: req.center._id });
  if (!user) throw new ApiError(404, 'User not found.');
  if (Object.prototype.hasOwnProperty.call(req.body, 'active')) user.active = Boolean(req.body.active);
  if (req.body.role && ['manager', 'operator'].includes(req.body.role)) user.role = req.body.role;
  await user.save();
  res.json({ success: true, user: { id: String(user._id), role: user.role, active: user.active } });
});

function pagination(query) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(query.limit, 10) || 50));
  return { page, limit, skip: (page - 1) * limit };
}

const listActivity = asyncHandler(async (req, res) => {
  if (!canManageUsers(req.user)) throw new ApiError(403, 'Only an owner can view activity logs.');
  const { page, limit, skip } = pagination(req.query);
  const [items, total] = await Promise.all([
    ActivityLog.find({ centerId: req.center._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    ActivityLog.countDocuments({ centerId: req.center._id }),
  ]);
  res.json({ success: true, activity: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

const listAudit = asyncHandler(async (req, res) => {
  if (!canManageUsers(req.user)) throw new ApiError(403, 'Only an owner can view audit logs.');
  const { page, limit, skip } = pagination(req.query);
  const [items, total] = await Promise.all([
    AuditLog.find({ centerId: req.center._id }).sort({ createdAt: -1 }).skip(skip).limit(limit),
    AuditLog.countDocuments({ centerId: req.center._id }),
  ]);
  res.json({ success: true, audit: items, pagination: { page, limit, total, pages: Math.ceil(total / limit) } });
});

module.exports = { listUsers, createUser, updateUser, listActivity, listAudit };
