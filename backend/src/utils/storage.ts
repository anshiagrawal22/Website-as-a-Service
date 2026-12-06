/**
 * storage.ts — Swappable file-storage adapter.
 *
 * Currently uses local disk (`uploads/` directory).
 * To switch to S3 or Cloudinary, implement the StorageAdapter interface below
 * and export it as `storage` instead of `localStorageAdapter`.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Request } from 'express';
import { S3Client, PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// ─── Types ────────────────────────────────────────────────────────────────────

export interface StorageAdapter {
  /** Save a file buffer. Returns the public URL. */
  save(filename: string, buffer: Buffer, mimeType: string): Promise<string>;
  /** Delete a file by its filename (not full URL). */
  delete(filename: string): Promise<void>;
  /** Derive a public URL from a stored filename. */
  publicUrl(filename: string, req?: Request): string;
}

// ─── Local Disk Adapter ───────────────────────────────────────────────────────

const uploadsDir = process.env.UPLOADS_DIR
  ? path.resolve(process.env.UPLOADS_DIR)
  : path.resolve(__dirname, '../../uploads');

if (!fs.existsSync(uploadsDir)) {
  fs.mkdirSync(uploadsDir, { recursive: true });
}

export const localStorageAdapter: StorageAdapter = {
  async save(filename: string, buffer: Buffer, _mimeType: string): Promise<string> {
    const filePath = path.join(uploadsDir, filename);
    await fs.promises.writeFile(filePath, buffer);
    return `/uploads/${filename}`;
  },

  async delete(filename: string): Promise<void> {
    const filePath = path.join(uploadsDir, filename);
    try {
      await fs.promises.unlink(filePath);
    } catch {
      // Silently ignore if file doesn't exist
    }
  },

  publicUrl(filename: string, req?: Request): string {
    if (req) {
      const protocol = req.protocol;
      const host = req.get('host') || 'localhost:5001';
      return `${protocol}://${host}/uploads/${filename}`;
    }
    const appUrl = process.env.APP_URL || 'http://localhost:5001';
    return `${appUrl}/uploads/${filename}`;
  },
};

// ─── S3 / Cloudflare R2 Adapter ───────────────────────────────────────────────

function createS3Client(): S3Client {
  return new S3Client({
    region: process.env.S3_REGION || 'auto',
    // S3-compatible services (Supabase Storage, Cloudflare R2) use their own endpoint with
    // path-style addresses, and only checksum requests where the S3 API requires it.
    ...(process.env.S3_ENDPOINT
      ? {
          endpoint: process.env.S3_ENDPOINT,
          forcePathStyle: true,
          requestChecksumCalculation: 'WHEN_REQUIRED' as const,
          responseChecksumValidation: 'WHEN_REQUIRED' as const,
        }
      : {}),
    credentials: {
      accessKeyId: process.env.S3_ACCESS_KEY_ID || '',
      secretAccessKey: process.env.S3_SECRET_ACCESS_KEY || '',
    },
  });
}

export const s3StorageAdapter: StorageAdapter = {
  async save(filename: string, buffer: Buffer, mimeType: string): Promise<string> {
    const bucket = process.env.S3_BUCKET;
    if (!bucket) throw new Error('S3_BUCKET is not configured.');
    const client = createS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: filename,
        Body: buffer,
        ContentType: mimeType,
      })
    );
    return this.publicUrl(filename);
  },

  async delete(filename: string): Promise<void> {
    const bucket = process.env.S3_BUCKET;
    if (!bucket) return;
    const client = createS3Client();
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: filename })).catch(() => {});
  },

  publicUrl(filename: string): string {
    const base = (process.env.S3_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
    if (base) return `${base}/${filename}`;
    const bucket = process.env.S3_BUCKET || '';
    const region = process.env.S3_REGION || 'us-east-1';
    return `https://${bucket}.s3.${region}.amazonaws.com/${filename}`;
  },
};

/** The active storage adapter — controlled via STORAGE_DRIVER=local|s3 */
export const storage: StorageAdapter =
  process.env.STORAGE_DRIVER === 's3' ? s3StorageAdapter : localStorageAdapter;

// ─── Multer Helper ────────────────────────────────────────────────────────────

import multer from 'multer';
import { AppError } from '../middlewares/errorHandler.js';

// SVG is excluded on purpose: SVG files can contain scripts that would run on our origin.
const MIME_EXTENSIONS: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'image/gif': '.gif',
};
const ALLOWED_MIME = new Set(Object.keys(MIME_EXTENSIONS));
const MAX_FILE_SIZE = parseInt(process.env.MAX_UPLOAD_BYTES || '5242880', 10); // 5 MB default

/** Multer instance with memory storage so we can pass the buffer to the adapter */
export const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_FILE_SIZE },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_MIME.has(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new AppError(`File type "${file.mimetype}" is not allowed. Use JPEG, PNG, WEBP or GIF.`, 400));
    }
  },
});

/** Generate a unique filename for an upload */
export function generateFilename(originalname: string, prefix = 'asset', mimetype?: string): string {
  // Prefer the extension implied by the validated MIME type over the client-supplied name
  const ext = (mimetype && MIME_EXTENSIONS[mimetype]) || path.extname(originalname).toLowerCase() || '.jpg';
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const safePrefix = String(prefix).toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) || 'asset';
  return `${safePrefix}-${unique}${ext}`;
}
