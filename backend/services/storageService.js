const fs = require('fs/promises');
const path = require('path');
const { uploadsRoot } = require('../utils/uploadPaths');

/**
 * Return the actual bytes held for a print center.  This deliberately walks
 * the center directory instead of summing MongoDB metadata, so the dashboard
 * remains correct after a process crash, a manual file repair, or retention
 * cleanup that has to retry.
 */
async function directorySize(directory) {
  let total = 0;
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return 0;
    throw error;
  }

  await Promise.all(entries.map(async (entry) => {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      total += await directorySize(entryPath);
      return;
    }
    if (entry.isFile()) {
      const stats = await fs.stat(entryPath);
      total += stats.size;
    }
  }));
  return total;
}

function centerUploadDirectory(shopId) {
  const directory = path.resolve(uploadsRoot, String(shopId || ''));
  if (!String(shopId || '') || !directory.startsWith(`${uploadsRoot}${path.sep}`)) {
    throw new Error('Invalid print center storage directory.');
  }
  return directory;
}

async function getCenterStorageBytes(shopId) {
  return directorySize(centerUploadDirectory(shopId));
}

module.exports = { directorySize, getCenterStorageBytes };
