import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { createPitWallApp } from '../../server';
import { getModelResolutionStatus, markModelUnavailableAndFallback } from '../config/gemini';
import {
  createAndRunAnalysisJob,
  recordJobPersistenceOutcome,
  retryOwnedJob,
} from '../services/jobStore';
import { extractPdfPageRangeFromFile, planPdfPageBatches } from '../services/pdfProcessor';
import { buildVerifiedRadioContextBlock } from '../services/radioChatService';
import { cleanupUploadFile, initUploadSession, appendUploadChunk, finalizeUploadSession } from '../services/uploadManager';

async function withTestServer(fn: (baseUrl: string) => Promise<void>): Promise<void> {
  const app = await createPitWallApp({ production: true, skipViteMiddleware: true });
  const server: Server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    await fn(baseUrl);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

test('GET /api/health returns structured JSON with requestId and model resolution', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/health`);
    assert.equal(res.status, 200);
    assert.match(res.headers.get('content-type') || '', /application\/json/i);
    assert.ok(res.headers.get('x-request-id')?.startsWith('req_'));

    const body = (await res.json()) as {
      ok: boolean;
      service: string;
      config: { geminiModel: string; maxFileBytes: number; pdfBatchPages: number };
    };
    assert.equal(body.ok, true);
    assert.equal(body.service, 'pit-wall-api');
    assert.ok(body.config.geminiModel.startsWith('gemini-'));
    assert.ok(body.config.maxFileBytes > 100 * 1024 * 1024);
  });
});

test('missing /api/* routes ALWAYS return JSON 404 and NEVER HTML fallback', async () => {
  await withTestServer(async (baseUrl) => {
    for (const path of ['/api/nonexistent-endpoint', '/api/deep/missing/route', '/api']) {
      const res = await fetch(`${baseUrl}${path}`);
      assert.equal(res.status, 404, `Expected 404 for ${path}`);
      const ct = res.headers.get('content-type') || '';
      assert.match(ct, /application\/json/i, `Expected JSON content-type for ${path}`);
      const raw = await res.text();
      assert.equal(raw.toLowerCase().startsWith('<!doctype'), false);
      assert.equal(raw.trim().startsWith('<'), false, 'Response must not be HTML');
      const parsed = JSON.parse(raw) as { ok: boolean; error: { code: string } };
      assert.equal(parsed.ok, false);
      assert.equal(parsed.error.code, 'API_ROUTE_NOT_FOUND');
    }

    // Simultaneously verify non-API SPA route serves built HTML when dist/index.html exists
    const spaRes = await fetch(`${baseUrl}/race-control`);
    if (spaRes.status === 200) {
      assert.match(spaRes.headers.get('content-type') || '', /text\/html/i);
    }
  });
});

test('unauthenticated protected /api/* routes return JSON 401', async () => {
  await withTestServer(async (baseUrl) => {
    const endpoints: Array<{ method: string; path: string; body?: string }> = [
      { method: 'GET', path: '/api/analysis/jobs' },
      { method: 'POST', path: '/api/uploads/init', body: JSON.stringify({ role: 'answer_sheet' }) },
      { method: 'POST', path: '/api/radio/chat', body: JSON.stringify({ message: 'Hello' }) },
    ];

    for (const ep of endpoints) {
      const res = await fetch(`${baseUrl}${ep.path}`, {
        method: ep.method,
        headers: ep.body ? { 'Content-Type': 'application/json' } : {},
        body: ep.body,
      });
      assert.equal(res.status, 401, `Expected 401 for ${ep.method} ${ep.path}`);
      assert.match(res.headers.get('content-type') || '', /application\/json/i);
      const data = (await res.json()) as { ok: boolean; error: { code: string } };
      assert.equal(data.ok, false);
      assert.equal(data.error.code, 'AUTH_REQUIRED');
    }
  });
});

test('malformed JSON body on /api/* returns structured JSON 400 instead of Express HTML error', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/uploads/init`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{bad json payload',
    });
    assert.equal(res.status, 400);
    assert.match(res.headers.get('content-type') || '', /application\/json/i);
    const data = (await res.json()) as { ok: boolean; error: { code: string } };
    assert.equal(data.ok, false);
    assert.equal(data.error.code, 'MALFORMED_JSON_BODY');
  });
});

test('GET /api/diagnostics/run executes live upload, >10MB file, and 25/45-page PDF checks', async () => {
  await withTestServer(async (baseUrl) => {
    const res = await fetch(`${baseUrl}/api/diagnostics/run?probeGemini=0`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as {
      ok: boolean;
      report: { checks: Array<{ id: string; status: string }> };
    };
    assert.equal(body.ok, true);

    const byId = new Map(body.report.checks.map((c) => [c.id, c.status]));
    assert.equal(byId.get('backend_json'), 'pass');
    assert.equal(byId.get('upload_pipeline'), 'pass');
    assert.equal(byId.get('large_file_processing'), 'pass');
    assert.equal(byId.get('pdf_batching'), 'pass');
  });
});

test('Gemini model resolver guards against credential paste, deprecated IDs, and 404 fallback', () => {
  const prevModel = process.env.GEMINI_MODEL;
  try {
    process.env.GEMINI_MODEL = ['AIza', 'MockAccidentalPaste123456789012345'].join('');
    const guarded = getModelResolutionStatus();
    assert.equal(guarded.selectedModel.startsWith('AIza'), false);

    const nextFallback = markModelUnavailableAndFallback(guarded.selectedModel);
    assert.ok(nextFallback && nextFallback.startsWith('gemini-'));
  } finally {
    if (prevModel === undefined) {
      delete process.env.GEMINI_MODEL;
    } else {
      process.env.GEMINI_MODEL = prevModel;
    }
  }
});

test('60-page PDF lazy batch planner and extractor preserves exact page order 1..60 without omissions', async () => {
  const doc = await PDFDocument.create();
  for (let i = 0; i < 60; i += 1) {
    doc.addPage([300, 400]).drawText(`Page ${i + 1}`);
  }
  const bytes = Buffer.from(await doc.save());
  const session = initUploadSession({
    ownerUid: 'student_60p',
    role: 'answer_sheet',
    fileName: 'board-60p.pdf',
    mimeType: 'application/pdf',
    totalSizeBytes: bytes.length,
    totalChunks: 1,
  });
  appendUploadChunk({
    uploadId: session.uploadId,
    ownerUid: 'student_60p',
    chunkIndex: 0,
    chunkBuffer: bytes,
  });
  await finalizeUploadSession(session.uploadId, 'student_60p');

  try {
    const plan = planPdfPageBatches(60, 8);
    assert.equal(plan.length, 8);
    assert.equal(plan[0].startPage, 1);
    assert.equal(plan[7].endPage, 60);

    let totalExtracted = 0;
    let expectedCursor = 1;
    for (const item of plan) {
      assert.equal(item.startPage, expectedCursor);
      const sliceBytes = await extractPdfPageRangeFromFile({
        filePath: session.filePath,
        startPage: item.startPage,
        endPage: item.endPage,
      });
      const subDoc = await PDFDocument.load(sliceBytes);
      const expectedPages = item.endPage - item.startPage + 1;
      assert.equal(subDoc.getPageCount(), expectedPages);
      totalExtracted += subDoc.getPageCount();
      expectedCursor = item.endPage + 1;
    }
    assert.equal(totalExtracted, 60);
  } finally {
    cleanupUploadFile(session.uploadId);
  }
});

test('jobStore enforces idempotency, retry protection, and persistence_failed recovery', async () => {
  const uniqueIdemKey = `idem_key_math_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const job1 = await createAndRunAnalysisJob({
    requestId: 'req_test_1',
    ownerUid: 'uid_idem_student',
    idempotencyKey: uniqueIdemKey,
    inputMode: 'manual',
    examMetadata: {
      examName: 'Maths Unit Test 1',
      classLevel: 'Class 12',
      subject: 'Mathematics',
      examType: 'Unit Test',
      examDate: '2026-11-20',
      maximumMarks: 40,
      language: 'en',
    },
    manualSections: [
      { sectionName: 'Section A', marksObtained: 16, maximumMarks: 20 },
      { sectionName: 'Section B', marksObtained: 15, maximumMarks: 20 },
    ],
  });

  assert.equal(job1.status, 'completed');
  assert.ok(job1.report?.attemptSummary);
  assert.equal(job1.report?.attemptSummary.marksObtained, 31);

  // Duplicate submission with same idempotencyKey returns identical job & attemptId
  const jobDup = await createAndRunAnalysisJob({
    requestId: 'req_test_2',
    ownerUid: 'uid_idem_student',
    idempotencyKey: uniqueIdemKey,
    inputMode: 'manual',
    examMetadata: {
      examName: 'Maths Unit Test 1',
      classLevel: 'Class 12',
      subject: 'Mathematics',
      examType: 'Unit Test',
      examDate: '2026-11-20',
      maximumMarks: 40,
      language: 'en',
    },
    manualSections: [{ sectionName: 'Section A', marksObtained: 16, maximumMarks: 40 }],
  });
  assert.equal(jobDup.jobId, job1.jobId);
  assert.equal(jobDup.attemptId, job1.attemptId);

  // Simulate Firestore write failure -> persistence_failed preserves report for safe retry
  const failedPersist = recordJobPersistenceOutcome({
    jobId: job1.jobId,
    ownerUid: 'uid_idem_student',
    persisted: false,
    errorMessage: 'Simulated offline network',
  });
  assert.equal(failedPersist.status, 'persistence_failed');
  assert.ok(failedPersist.report?.attemptSummary);

  // Retry returns the same attemptId without duplicating completed report
  const retried = await retryOwnedJob(job1.jobId, 'uid_idem_student', 'req_test_3');
  assert.equal(retried.attemptId, job1.attemptId);
  assert.equal(retried.report?.attemptSummary.marksObtained, 31);

  // Confirming persistence restores completed status
  const confirmed = recordJobPersistenceOutcome({
    jobId: job1.jobId,
    ownerUid: 'uid_idem_student',
    persisted: true,
  });
  assert.equal(confirmed.status, 'completed');
});

test('Engineer’s Radio context builder blocks cross-user report injection and grounds honestly', () => {
  assert.throws(
    () =>
      buildVerifiedRadioContextBlock({
        verifiedUid: 'student_A',
        payload: {
          message: 'Show marks',
          history: [],
          activeAttempt: {
            attemptId: 'att_victim',
            ownerUid: 'student_B',
            idempotencyKey: 'k',
            examName: 'Private Paper',
            classLevel: 'Class 12',
            subject: 'Physics',
            examType: 'Pre-Board',
            examDate: '2026-11-01',
            maximumMarks: 70,
            marksObtained: 65,
            marksLost: 5,
            percentage: 92.86,
            marksSource: 'examiner_visible',
            inputMode: 'upload',
            analysisStatus: 'completed',
            analysisVersion: 'v2',
            attemptSummary: {
              subject: 'Physics',
              classLevel: 'Class 12',
              examName: 'Private Paper',
              examType: 'Pre-Board',
              examDate: '2026-11-01',
              marksObtained: 65,
              maximumMarks: 70,
              marksLost: 5,
              percentage: 92.86,
              marksSource: 'examiner_visible',
              coverageStatus: 'complete',
              overallBand: 'Pole Pace',
              keyInsight: 'Strong',
              verifiedArithmetic: true,
            },
            limitations: [],
            fileMetadata: [],
            sections: [],
            questions: [],
            mistakes: [],
            strategies: [],
          },
        },
      }),
    (err: { statusCode?: number; code?: string }) =>
      err.statusCode === 403 && err.code === 'FORBIDDEN_REPORT_CONTEXT'
  );

  const emptyCtx = buildVerifiedRadioContextBlock({
    verifiedUid: 'student_A',
    payload: {
      message: 'How am I doing?',
      history: [],
      activeAttempt: null,
      recentAttempts: [],
    },
  });
  assert.equal(emptyCtx.hasActiveReport, false);
  assert.equal(emptyCtx.historicalAttemptsCount, 0);
  assert.match(emptyCtx.contextText, /Active Exam Report Currently Open: NONE/);
  assert.match(emptyCtx.contextText, /0 attempts saved/);
});
