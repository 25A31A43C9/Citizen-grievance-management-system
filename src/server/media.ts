// src/server/media.ts
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

export const UPLOADS_ROOT = path.resolve(process.cwd(), 'uploads');

export const ALLOWED_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const ALLOWED_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/wav',
  'audio/x-wav',
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/x-m4a',
  'audio/m4a',
  'audio/ogg',
]);

export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_AUDIO_BYTES = 15 * 1024 * 1024; // 15 MB

const MIME_TO_EXT: Record<string, string> = {
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/png': '.png',
  'image/webp': '.webp',
  'audio/webm': '.webm',
  'audio/wav': '.wav',
  'audio/x-wav': '.wav',
  'audio/mpeg': '.mp3',
  'audio/mp3': '.mp3',
  'audio/mp4': '.m4a',
  'audio/x-m4a': '.m4a',
  'audio/m4a': '.m4a',
  'audio/ogg': '.ogg',
};

export function normalizeMime(mime: string): string {
  return mime.split(';')[0].trim().toLowerCase();
}

export function ensureUploadsDir(): void {
  if (!fs.existsSync(UPLOADS_ROOT)) {
    fs.mkdirSync(UPLOADS_ROOT, { recursive: true });
  }
}

export function saveUploadedBuffer(buffer: Buffer, mimeType: string, kind: 'image' | 'audio'): {
  storedFileName: string;
  absolutePath: string;
  normalizedMime: string;
} {
  ensureUploadsDir();
  const normalizedMime = normalizeMime(mimeType);
  const allowed = kind === 'image' ? ALLOWED_IMAGE_MIMES : ALLOWED_AUDIO_MIMES;
  if (!allowed.has(normalizedMime)) {
    throw new Error(`Unsupported ${kind} file format: ${normalizedMime}`);
  }
  const maxBytes = kind === 'image' ? MAX_IMAGE_BYTES : MAX_AUDIO_BYTES;
  if (buffer.byteLength > maxBytes) {
    throw new Error(
      `File exceeds maximum allowed size (${Math.round(maxBytes / (1024 * 1024))} MB).`,
    );
  }
  const ext = MIME_TO_EXT[normalizedMime] ?? (kind === 'image' ? '.jpg' : '.webm');
  const storedFileName = `${kind}-${crypto.randomUUID()}${ext}`;
  const absolutePath = path.resolve(UPLOADS_ROOT, storedFileName);
  if (!absolutePath.startsWith(UPLOADS_ROOT + path.sep)) {
    throw new Error('Invalid upload path.');
  }
  fs.writeFileSync(absolutePath, buffer);
  return { storedFileName, absolutePath, normalizedMime };
}

export function resolveSafeUploadPath(storedFileName: string): string | null {
  const baseName = path.basename(storedFileName);
  const resolved = path.resolve(UPLOADS_ROOT, baseName);
  if (!resolved.startsWith(UPLOADS_ROOT + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return resolved;
}
