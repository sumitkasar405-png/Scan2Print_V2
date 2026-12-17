const { createClient } = require('@supabase/supabase-js');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs/promises');
const path = require('path');

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const BUCKET_NAME = process.env.SUPABASE_STORAGE_BUCKET || 'scan2print-uploads';

let supabase = null;

function isSupabaseConfigured() {
  return !!(SUPABASE_URL && SUPABASE_SERVICE_KEY);
}

function getSupabase() {
  if (!supabase) {
    if (!isSupabaseConfigured()) {
      return null;
    }
    supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_KEY, {
      auth: { persistSession: false }
    });
  }
  return supabase;
}

function generateStoragePath(shopId, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  const uuid = uuidv4();
  return `${shopId}/${uuid}${ext}`;
}

/**
 * Upload file buffer to Supabase Storage, or fall back to local storage
 * @returns {Promise<{storagePath: string, localPath: string|null, size: number, isSupabase: boolean}>}
 */
async function uploadFile(fileBuffer, shopId, originalName, mimeType) {
  const sb = getSupabase();
  
  if (sb) {
    // Supabase is configured, upload to Supabase
    const storagePath = generateStoragePath(shopId, originalName);
    
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .upload(storagePath, fileBuffer, {
        contentType: mimeType,
        upsert: false
      });
    
    if (error) throw new Error(`Supabase upload failed: ${error.message}`);
    
    return { storagePath: data.path, localPath: null, size: fileBuffer.length, isSupabase: true };
  }
  
  // Fallback to local storage for development
  const { uploadsRoot } = require('../utils/uploadPaths');
  const path = require('path');
  
  const localFilePath = path.join(uploadsRoot, generateStoragePath(shopId, originalName));
  await fs.mkdir(path.dirname(localFilePath), { recursive: true });
  await fs.writeFile(localFilePath, fileBuffer);
  
  // Return local path for database storage, and internal tracking path
  return { storagePath: `local://${localFilePath}`, localPath: localFilePath, size: fileBuffer.length, isSupabase: false };
}

/**
 * Generate signed URL for secure access
 * @param {string} storagePath - Path in bucket (or local path with local:// prefix)
 * @param {number} expiresIn - Expiry in seconds (default 1 hour)
 * @returns {Promise<string>}
 */
async function getSignedUrl(storagePath, expiresIn = 3600) {
  const sb = getSupabase();
  
  if (sb && storagePath && !storagePath.startsWith('local://')) {
    // Supabase is configured, generate signed URL
    const { data, error } = await supabase.storage
      .from(BUCKET_NAME)
      .createSignedUrl(storagePath, expiresIn);
    
    if (error) throw new Error(`Signed URL failed: ${error.message}`);
    return data.signedUrl;
  }
  
  // Local file - return a direct URL or proxy path
  // For local development, we can't generate signed URLs, so return the local path
  // The controller will handle local files by serving them directly
  if (storagePath.startsWith('local://')) {
    return storagePath.replace('local://', '');
  }
  
  throw new Error('No valid storage path for signed URL');
}

/**
 * Delete single file
 * @returns {Promise<boolean>}
 */
async function deleteFile(storagePath) {
  const sb = getSupabase();
  
  if (sb && storagePath && !storagePath.startsWith('local://')) {
    const { error } = await supabase.storage
      .from(BUCKET_NAME)
      .remove([storagePath]);
    
    if (error) {
      console.error(`Supabase delete failed: ${error.message}`);
      return false;
    }
    return true;
  }
  
  // Local file cleanup
  if (storagePath.startsWith('local://')) {
    const localPath = storagePath.replace('local://', '');
    try {
      await fs.unlink(localPath);
      return true;
    } catch (error) {
      if (error.code !== 'ENOENT') console.error(`Local delete failed: ${error.message}`);
      return false;
    }
  }
  
  return false;
}

/**
 * Delete multiple files (for cleanup artifacts)
 * @returns {Promise<number>} Count of deleted files
 */
async function deleteFiles(storagePaths) {
  if (!storagePaths?.length) return 0;
  
  const sb = getSupabase();
  let deletedCount = 0;
  
  if (sb) {
    // Separate Supabase and local paths
    const supabasePaths = storagePaths.filter(p => !p.startsWith('local://'));
    const localPaths = storagePaths.filter(p => p.startsWith('local://'));
    
    if (supabasePaths.length > 0) {
      const { error } = await supabase.storage
        .from(BUCKET_NAME)
        .remove(supabasePaths);
      
      if (error) {
        console.error(`Supabase batch delete failed: ${error.message}`);
      } else {
        deletedCount += supabasePaths.length;
      }
    }
    
    // Delete local files
    for (const localPath of localPaths) {
      const localFilePath = localPath.replace('local://', '');
      try {
        await fs.unlink(localFilePath);
        deletedCount++;
      } catch (error) {
        if (error.code !== 'ENOENT') console.error(`Local delete failed: ${error.message}`);
      }
    }
  } else {
    // All local
    for (const localPath of storagePaths) {
      const localFilePath = localPath.replace('local://', '');
      try {
        await fs.unlink(localFilePath);
        deletedCount++;
      } catch (error) {
        if (error.code !== 'ENOENT') console.error(`Local delete failed: ${error.message}`);
      }
    }
  }
  
  return deletedCount;
}

function generateStoragePath(shopId, originalName) {
  const ext = path.extname(originalName).toLowerCase();
  const uuid = uuidv4();
  return `${shopId}/${uuid}${ext}`;
}

module.exports = {
  uploadFile,
  getSignedUrl,
  deleteFile,
  deleteFiles,
  generateStoragePath
};
