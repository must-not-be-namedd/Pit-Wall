import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PITWALL_CONFIG } from '../config/gemini';
import type { DocumentRole, UploadedFileMeta, UploadSessionStatus } from '../../shared/types';
import { inspectPdfPageCount } from './pdfProcessor';

export interface UploadSession {
  uploadId: string;
  ownerUid: string;
  role: DocumentRole;
  fileName: string;
  declaredMimeType: string;
  detectedMimeType: string | null;
  totalSizeBytes: number;
  totalChunks: number;
  receivedChunks: number[];
  receivedBytes: number;
  pageCount: number;
  status: 'uploading' | 'ready' | 'failed' | 'deleted';
  filePath: string;
  createdAt: string;
  updatedAt: string;
}

const UPLOADS_DIR = path.resolve(PITWALL_CONFIG.tempRootDir, 'uploads');
const SESSIONS_META_PATH = path.resolve(PITWALL_CONFIG.tempRootDir, 'upload-sessions.json');
const SAFE_ID_REGEX = /^[a-zA-Z0-9_-]{8,96}$/;

const sessions = new Map<string, UploadSession>();

function ensureDirs(): void {
  fs.mkdirSync(UPLOADS_DIR, { recursive: true });
}

function loadPersistedSessions(): void {
  ensureDirs();
  if (!fs.existsSync(SESSIONS_META_PATH)) return;
  try {
    const raw = JSON.parse(fs.readFileSync(SESSIONS_META_PATH, 'utf8')) as UploadSession[];
    for (const s of raw) {
      if (s && SAFE_ID_REGEX.test(s.uploadId) && fs.existsSync(s.filePath)) {
        sessions.set(s.uploadId, s);
      }
    }
  } catch {
    // Ignore corrupt transient state on cold start
  }
}

function persistSessions(): void {
  ensureDirs();
  try {
    fs.writeFileSync(SESSIONS_META_PATH, JSON.stringify(Array.from(sessions.values()), null, 2));
  } catch {
    // Non-fatal in ephemeral environment
  }
}

loadPersistedSessions();

function resolveSafeUploadPath(uploadId: string): string {
  if (!SAFE_ID_REGEX.test(uploadId)) {
    throw Object.assign(new Error('Invalid upload identifier.'), { statusCode: 400, code: 'INVALID_UPLOAD_ID' });
  }
  const resolved = path.resolve(UPLOADS_DIR, `${uploadId}.bin`);
  if (!resolved.startsWith(UPLOADS_DIR + path.sep)) {
    throw Object.assign(new Error('Invalid upload storage path.'), { statusCode: 400, code: 'PATH_CONFINEMENT_ERROR' });
  }
  return resolved;
}

/**
 * Inspects file magic bytes to prevent MIME spoofing or corrupt binary uploads.
 */
export function detectMagicMimeType(header: Buffer): string | null {
  if (header.length >= 5 && header.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (
    header.length >= 8 &&
    header[0] === 0x89 &&
    header[1] === 0x50 &&
    header[2] === 0x4e &&
    header[3] === 0x47
  ) {
    return 'image/png';
  }
  if (header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    header.length >= 12 &&
    header.subarray(0, 4).toString('ascii') === 'RIFF' &&
    header.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }
  return null;
}

export function initUploadSession(params: {
  ownerUid: string;
  role: DocumentRole;
  fileName: string;
  mimeType: string;
  totalSizeBytes: number;
  totalChunks: number;
}): UploadSession {
  ensureDirs();
  const normalizedMime = params.mimeType === 'image/jpg' ? 'image/jpeg' : params.mimeType.toLowerCase();
  if (!PITWALL_CONFIG.allowedMimeTypes.has(normalizedMime)) {
    throw Object.assign(
      new Error('Unsupported file format. Accepted formats: PDF, JPG, JPEG, PNG, and WEBP.'),
      { statusCode: 400, code: 'UNSUPPORTED_FILE_TYPE' }
    );
  }
  if (!Number.isFinite(params.totalSizeBytes) || params.totalSizeBytes <= 0) {
    throw Object.assign(new Error('File cannot be empty.'), { statusCode: 400, code: 'EMPTY_FILE' });
  }
  if (params.totalSizeBytes > PITWALL_CONFIG.maxFileBytes) {
    throw Object.assign(
      new Error(
        `File exceeds the transient container storage/memory ceiling (${Math.round(
          PITWALL_CONFIG.maxFileBytes / (1024 * 1024)
        )} MB per document). Split or compress the scan and retry.`
      ),
      { statusCode: 413, code: 'FILE_TOO_LARGE' }
    );
  }
  if (
    !Number.isInteger(params.totalChunks) ||
    params.totalChunks < 1 ||
    params.totalChunks > PITWALL_CONFIG.maxUploadChunks
  ) {
    throw Object.assign(
      new Error(`Invalid chunk count (must be 1 to ${PITWALL_CONFIG.maxUploadChunks}).`),
      { statusCode: 400, code: 'INVALID_CHUNKS' }
    );
  }

  const uploadId = `upl_${crypto.randomBytes(12).toString('hex')}`;
  const filePath = resolveSafeUploadPath(uploadId);
  fs.writeFileSync(filePath, Buffer.alloc(0));

  const now = new Date().toISOString();
  const session: UploadSession = {
    uploadId,
    ownerUid: params.ownerUid,
    role: params.role,
    fileName: params.fileName.replace(/[^\w.\-() ]+/g, '_').slice(0, 140) || 'document',
    declaredMimeType: normalizedMime,
    detectedMimeType: null,
    totalSizeBytes: params.totalSizeBytes,
    totalChunks: params.totalChunks,
    receivedChunks: [],
    receivedBytes: 0,
    pageCount: normalizedMime === 'application/pdf' ? 0 : 1,
    status: 'uploading',
    filePath,
    createdAt: now,
    updatedAt: now,
  };

  sessions.set(uploadId, session);
  persistSessions();
  return session;
}

export function getOwnedUploadSession(uploadId: string, ownerUid: string): UploadSession {
  const session = sessions.get(uploadId);
  if (!session || session.status === 'deleted') {
    throw Object.assign(new Error('Upload session not found or already cleaned up.'), {
      statusCode: 404,
      code: 'UPLOAD_NOT_FOUND',
    });
  }
  if (session.ownerUid !== ownerUid) {
    throw Object.assign(new Error('Forbidden: upload does not belong to the authenticated user.'), {
      statusCode: 403,
      code: 'UPLOAD_FORBIDDEN',
    });
  }
  return session;
}

export function getOwnedUploadStatus(uploadId: string, ownerUid: string): UploadSessionStatus {
  const s = getOwnedUploadSession(uploadId, ownerUid);
  return {
    uploadId: s.uploadId,
    role: s.role,
    fileName: s.fileName,
    mimeType: s.detectedMimeType || s.declaredMimeType,
    totalSizeBytes: s.totalSizeBytes,
    totalChunks: s.totalChunks,
    chunkSizeBytes: PITWALL_CONFIG.uploadChunkBytes,
    receivedChunks: [...s.receivedChunks],
    receivedBytes: s.receivedBytes,
    pageCount: s.pageCount,
    status: s.status,
    updatedAt: s.updatedAt,
  };
}

export function appendUploadChunk(params: {
  uploadId: string;
  ownerUid: string;
  chunkIndex: number;
  chunkBuffer: Buffer;
}): UploadSession {
  const session = getOwnedUploadSession(params.uploadId, params.ownerUid);
  if (session.status !== 'uploading') {
    throw Object.assign(new Error('Upload session is no longer accepting chunks.'), {
      statusCode: 409,
      code: 'UPLOAD_NOT_OPEN',
    });
  }
  if (
    !Number.isInteger(params.chunkIndex) ||
    params.chunkIndex < 0 ||
    params.chunkIndex >= session.totalChunks
  ) {
    throw Object.assign(new Error('Chunk index out of bounds.'), { statusCode: 400, code: 'INVALID_CHUNK_INDEX' });
  }

  // Idempotent chunk write: allow retrying the same chunk index cleanly
  const offset = params.chunkIndex * PITWALL_CONFIG.uploadChunkBytes;
  if (offset + params.chunkBuffer.length > PITWALL_CONFIG.maxFileBytes) {
    throw Object.assign(new Error('Chunk exceeds maximum file size ceiling.'), {
      statusCode: 413,
      code: 'FILE_TOO_LARGE',
    });
  }

  const fd = fs.openSync(session.filePath, 'r+');
  try {
    fs.writeSync(fd, params.chunkBuffer, 0, params.chunkBuffer.length, offset);
  } finally {
    fs.closeSync(fd);
  }

  if (!session.receivedChunks.includes(params.chunkIndex)) {
    session.receivedChunks.push(params.chunkIndex);
    session.receivedChunks.sort((a, b) => a - b);
    session.receivedBytes += params.chunkBuffer.length;
  }
  session.updatedAt = new Date().toISOString();
  persistSessions();
  return session;
}

export async function finalizeUploadSession(uploadId: string, ownerUid: string): Promise<UploadedFileMeta> {
  const session = getOwnedUploadSession(uploadId, ownerUid);
  if (session.status === 'ready') {
    return {
      uploadId: session.uploadId,
      role: session.role,
      fileName: session.fileName,
      mimeType: session.detectedMimeType || session.declaredMimeType,
      sizeBytes: session.totalSizeBytes,
      pageCount: session.pageCount,
    };
  }

  if (session.receivedChunks.length !== session.totalChunks) {
    throw Object.assign(
      new Error(
        `Upload incomplete: received ${session.receivedChunks.length} of ${session.totalChunks} chunks.`
      ),
      { statusCode: 400, code: 'INCOMPLETE_UPLOAD' }
    );
  }

  const stat = fs.statSync(session.filePath);
  if (stat.size <= 0) {
    throw Object.assign(new Error('Uploaded file has zero bytes.'), { statusCode: 400, code: 'EMPTY_FILE' });
  }

  // Read only the first 32 bytes for magic-byte verification
  const headerBuf = Buffer.alloc(32);
  const fd = fs.openSync(session.filePath, 'r');
  try {
    fs.readSync(fd, headerBuf, 0, 32, 0);
  } finally {
    fs.closeSync(fd);
  }

  const detectedMime = detectMagicMimeType(headerBuf);
  if (!detectedMime || !PITWALL_CONFIG.allowedMimeTypes.has(detectedMime)) {
    cleanupUploadFile(uploadId);
    throw Object.assign(
      new Error(
        'File signature verification failed. The uploaded file does not appear to be a valid PDF, JPG, PNG, or WEBP document.'
      ),
      { statusCode: 400, code: 'INVALID_FILE_SIGNATURE' }
    );
  }

  session.detectedMimeType = detectedMime;

  let pageCount = 1;
  if (detectedMime === 'application/pdf') {
    pageCount = await inspectPdfPageCount(session.filePath);
  }

  // Compute short SHA-256 prefix via stream without buffering whole file into RAM
  const hash = crypto.createHash('sha256');
  await new Promise<void>((resolve, reject) => {
    const stream = fs.createReadStream(session.filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve());
    stream.on('error', reject);
  });

  session.pageCount = pageCount;
  session.totalSizeBytes = stat.size;
  session.status = 'ready';
  session.updatedAt = new Date().toISOString();
  persistSessions();

  return {
    uploadId: session.uploadId,
    role: session.role,
    fileName: session.fileName,
    mimeType: detectedMime,
    sizeBytes: stat.size,
    pageCount,
    sha256Prefix: hash.digest('hex').slice(0, 12),
  };
}

export function cleanupUploadFile(uploadId: string): void {
  const session = sessions.get(uploadId);
  if (!session) return;
  try {
    if (fs.existsSync(session.filePath)) {
      fs.unlinkSync(session.filePath);
    }
  } catch {
    // Ignore already removed file
  }
  session.status = 'deleted';
  sessions.delete(uploadId);
  persistSessions();
}

export function cleanupExpiredUploads(maxAgeMs = 45 * 60 * 1000): number {
  const now = Date.now();
  let removed = 0;
  for (const [id, session] of sessions.entries()) {
    const age = now - new Date(session.updatedAt).getTime();
    if (age > maxAgeMs) {
      cleanupUploadFile(id);
      removed += 1;
    }
  }
  return removed;
}
