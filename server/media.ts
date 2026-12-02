import crypto from 'crypto';
import fs from 'fs';
import path from 'path';

export const UPLOADS_DIR = path.resolve(process.cwd(), 'uploads');
const SRC_ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'src', 'assets', 'images');
const DIST_ASSETS_IMAGES_DIR = path.resolve(process.cwd(), 'dist', 'src', 'assets', 'images');

export const MAX_SINGLE_IMAGE_BYTES = 8 * 1024 * 1024; // 8 MB per image

if (!fs.existsSync(UPLOADS_DIR)) {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

export interface DetectedImageFormat {
  mime: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/gif';
  ext: '.jpg' | '.png' | '.webp' | '.gif';
  excelExt: 'jpeg' | 'png' | 'gif' | null;
}

export function detectImageFormat(buffer: Buffer): DetectedImageFormat | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg', excelExt: 'jpeg' };
  }

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png', excelExt: 'png' };
  }

  // GIF: GIF87a or GIF89a
  if (
    buffer[0] === 0x47 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x38 &&
    (buffer[4] === 0x37 || buffer[4] === 0x39) &&
    buffer[5] === 0x61
  ) {
    return { mime: 'image/gif', ext: '.gif', excelExt: 'gif' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x45 &&
    buffer[10] === 0x42 &&
    buffer[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: '.webp', excelExt: null };
  }

  return null;
}

function resolveConfinedFile(baseDir: string, filename: string): string | null {
  const safeName = path.basename(filename);
  if (!safeName || safeName !== filename || safeName.includes('..')) {
    return null;
  }
  const resolved = path.resolve(baseDir, safeName);
  if (!resolved.startsWith(baseDir + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved) || !fs.statSync(resolved).isFile()) {
    return null;
  }
  return resolved;
}

export function resolveLocalImagePath(imageUrl: string): string | null {
  const trimmed = (imageUrl || '').trim();
  if (!trimmed || trimmed.includes('..')) return null;

  if (trimmed.startsWith('/uploads/')) {
    const filename = trimmed.slice('/uploads/'.length);
    return resolveConfinedFile(UPLOADS_DIR, filename);
  }

  if (trimmed.startsWith('/src/assets/images/')) {
    const filename = trimmed.slice('/src/assets/images/'.length);
    return (
      resolveConfinedFile(SRC_ASSETS_IMAGES_DIR, filename) ||
      resolveConfinedFile(DIST_ASSETS_IMAGES_DIR, filename)
    );
  }

  return null;
}

export function readLocalImageForExport(imageUrl: string): {
  buffer: Buffer;
  format: DetectedImageFormat;
  dataUrl: string;
} | null {
  const filePath = resolveLocalImagePath(imageUrl);
  if (!filePath) return null;

  try {
    const stat = fs.statSync(filePath);
    if (stat.size <= 0 || stat.size > MAX_SINGLE_IMAGE_BYTES) return null;
    const buffer = fs.readFileSync(filePath);
    const format = detectImageFormat(buffer);
    if (!format) return null;
    const dataUrl = `data:${format.mime};base64,${buffer.toString('base64')}`;
    return { buffer, format, dataUrl };
  } catch {
    return null;
  }
}

export function saveImageBufferToUploads(buffer: Buffer): string | null {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12 || buffer.length > MAX_SINGLE_IMAGE_BYTES) {
    return null;
  }
  const format = detectImageFormat(buffer);
  if (!format) return null;

  const filename = `${crypto.randomUUID()}${format.ext}`;
  const targetPath = path.resolve(UPLOADS_DIR, filename);
  if (!targetPath.startsWith(UPLOADS_DIR + path.sep)) {
    return null;
  }

  fs.writeFileSync(targetPath, buffer);
  return `/uploads/${filename}`;
}

const DATA_URL_RE = /^data:image\/(jpeg|jpg|png|webp|gif);base64,([A-Za-z0-9+/=\s]+)$/i;

export function saveDataUrlImageToUploads(rawDataUrl: unknown): string | null {
  if (typeof rawDataUrl !== 'string') return null;
  const trimmed = rawDataUrl.trim();
  if (!trimmed || trimmed.length > MAX_SINGLE_IMAGE_BYTES * 1.4) return null;

  const match = trimmed.match(DATA_URL_RE);
  if (!match) return null;

  try {
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    return saveImageBufferToUploads(buffer);
  } catch {
    return null;
  }
}
