import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { PITWALL_CONFIG } from '../config/gemini';
import {
  appendUploadChunk,
  cleanupUploadFile,
  finalizeUploadSession,
  getOwnedUploadSession,
  initUploadSession,
} from './uploadManager';

test('uploadManager handles >10 MB resumable chunked PDF upload and deletes temp file on cleanup', async () => {
  // Build a real valid PDF padded cleanly with PDF comments to exceed 10.5 MB
  const doc = await PDFDocument.create();
  for (let i = 0; i < 4; i++) {
    const page = doc.addPage([595, 842]);
    page.drawText(`Large Scan Page ${i + 1}`, { x: 40, y: 780, size: 14 });
  }
  const basePdf = Buffer.from(await doc.save());
  // Pad with a harmless trailing PDF comment so size > 10.5 MB while remaining a valid PDF
  const targetBytes = 10.5 * 1024 * 1024;
  const padSize = Math.max(0, Math.ceil(targetBytes - basePdf.length));
  const padding = Buffer.from('\n%' + 'A'.repeat(Math.max(0, padSize - 2)));
  const largePdf = Buffer.concat([basePdf, padding]);
  assert.ok(largePdf.length > 10 * 1024 * 1024, 'Synthetic PDF should exceed 10 MB');

  const chunkSize = PITWALL_CONFIG.uploadChunkBytes; // 2 MB
  const totalChunks = Math.ceil(largePdf.length / chunkSize);
  assert.ok(totalChunks >= 6, 'Should require >= 6 chunks of 2 MB');

  const session = initUploadSession({
    ownerUid: 'student_uid_001',
    role: 'answer_sheet',
    fileName: 'large_board_paper.pdf',
    mimeType: 'application/pdf',
    totalSizeBytes: largePdf.length,
    totalChunks,
  });

  // Upload chunks out of order + retry chunk 0 once to verify idempotent offset writes
  for (let i = totalChunks - 1; i >= 0; i--) {
    const start = i * chunkSize;
    const end = Math.min(largePdf.length, start + chunkSize);
    appendUploadChunk({
      uploadId: session.uploadId,
      ownerUid: 'student_uid_001',
      chunkIndex: i,
      chunkBuffer: largePdf.subarray(start, end),
    });
  }
  appendUploadChunk({
    uploadId: session.uploadId,
    ownerUid: 'student_uid_001',
    chunkIndex: 0,
    chunkBuffer: largePdf.subarray(0, chunkSize),
  });

  const meta = await finalizeUploadSession(session.uploadId, 'student_uid_001');
  assert.equal(meta.mimeType, 'application/pdf');
  assert.equal(meta.pageCount, 4);
  assert.equal(meta.sizeBytes, largePdf.length);
  assert.ok(meta.sha256Prefix, 'sha256Prefix should be defined');
  assert.equal(meta.sha256Prefix.length, 12);

  // Verify ownership enforcement
  assert.throws(
    () => getOwnedUploadSession(session.uploadId, 'other_student_uid'),
    /Forbidden/
  );

  // Verify temp cleanup deletes file from disk
  assert.equal(fs.existsSync(session.filePath), true);
  cleanupUploadFile(session.uploadId);
  assert.equal(fs.existsSync(session.filePath), false);
});

test('uploadManager rejects spoofed MIME file via magic-byte check and deletes temp file', async () => {
  const fakePdf = Buffer.from('This is actually plain text pretending to be a PDF.');
  const session = initUploadSession({
    ownerUid: 'student_uid_002',
    role: 'answer_sheet',
    fileName: 'spoofed.pdf',
    mimeType: 'application/pdf',
    totalSizeBytes: fakePdf.length,
    totalChunks: 1,
  });

  appendUploadChunk({
    uploadId: session.uploadId,
    ownerUid: 'student_uid_002',
    chunkIndex: 0,
    chunkBuffer: fakePdf,
  });

  await assert.rejects(
    async () => finalizeUploadSession(session.uploadId, 'student_uid_002'),
    (err: { code?: string }) => err.code === 'INVALID_FILE_SIGNATURE'
  );
  assert.equal(fs.existsSync(session.filePath), false);
});
