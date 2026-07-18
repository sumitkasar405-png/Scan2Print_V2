const PrintCenter = require('../models/PrintCenter');
const User = require('../models/User');
const { nextPublicId } = require('../utils/ids');
const { publicUploadUrl } = require('../utils/publicUrl');

async function getCenterForUser(user) {
  if (!user) return null;
  if (user.printCenterId) {
    const configured = await PrintCenter.findById(user.printCenterId);
    if (configured) return configured;
  }

  const existing = await PrintCenter.findOne({ ownerId: user._id });
  if (existing) {
    if (!user.printCenterId) {
      user.printCenterId = existing._id;
      await user.save({ validateBeforeSave: false });
    }
    return existing;
  }

  // Supports accounts created by the previous backend without changing their login contract.
  const { value: generatedShopId } = await nextPublicId('shop', 'PRT');
  const centerCode = (user.centerCode || generatedShopId).toUpperCase();
  const center = await PrintCenter.create({
    ownerId: user._id,
    shopId: generatedShopId,
    centerCode,
    name: user.printCenterName || user.fullName,
    address: user.address || '',
    uploadUrl: publicUploadUrl(centerCode),
    status: user.active === false ? 'disabled' : 'active',
  });
  user.printCenterId = center._id;
  await user.save({ validateBeforeSave: false });
  return center;
}

async function getCenterByCode(centerCode) {
  return PrintCenter.findOne({ centerCode: String(centerCode).trim().toUpperCase() });
}

async function getPublicCenterByCode(centerCode) {
  const center = await getCenterByCode(centerCode);
  if (center) return { center, owner: await User.findById(center.ownerId) };

  const legacyOwner = await User.findOne({ centerCode: String(centerCode).trim().toUpperCase() });
  if (!legacyOwner) return null;
  const legacyCenter = await getCenterForUser(legacyOwner);
  return { center: legacyCenter, owner: legacyOwner };
}

module.exports = { getCenterForUser, getCenterByCode, getPublicCenterByCode };
