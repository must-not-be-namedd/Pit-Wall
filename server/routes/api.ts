import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import { getGeminiClient, isGeminiConfigured, PITWALL_CONFIG } from '../config/gemini';
import {
  getConfiguredFirebaseProjectId,
  requireFirebaseAuth,
  verifyBearerToken,
} from '../middleware/auth';
import { classifyGeminiError } from '../services/geminiAnalyzer';
import {
  cancelOwnedJob,
  createAndRunAnalysisJob,
  getOwnedJob,
  listOwnedJobs,
  retryOwnedJob,
} from '../services/jobStore';
import { splitPdfIntoPageBatches } from '../services/pdfProcessor';
import {
  appendUploadChunk,
  cleanupExpiredUploads,
  cleanupUploadFile,
  finalizeUploadSession,
  getOwnedUploadSession,
  initUploadSession,
} from '../services/uploadManager';
import { createRequestId, logError, logInfo } from '../utils/logger';
import type { DiagnosticCheckResult, DiagnosticSuiteReport } from '../../shared/types';

export const apiRouter = express.Router();

// Attach requestId and strict JSON content-type header on every /api/* response
apiRouter.use((req: Request, res: Response, next: NextFunction) => {
  req.requestId = createRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// -----------------------------------------------------------------------------
// GET /api/health — Genuine runtime health telemetry
// -----------------------------------------------------------------------------
apiRouter.get('/health', (req: Request, res: Response) => {
  const firebaseProjectId = getConfiguredFirebaseProjectId();
  const tempReady = (() => {
    try {
      fs.mkdirSync(PITWALL_CONFIG.tempRootDir, { recursive: true });
      return true;
    } catch {
      return false;
    }
  })();

  cleanupExpiredUploads();

  res.status(200).json({
    ok: true,
    service: 'pit-wall-api',
    status: 'healthy',
    timestamp: new Date().toISOString(),
    uptimeSeconds: Math.round(process.uptime()),
    requestId: req.requestId,
    config: {
      geminiConfigured: isGeminiConfigured(),
      geminiModel: PITWALL_CONFIG.geminiModel,
      analysisVersion: PITWALL_CONFIG.analysisVersion,
      firebaseConfigured: Boolean(firebaseProjectId),
      firebaseProjectId: firebaseProjectId ?? null,
      tempStorageWritable: tempReady,
      uploadChunkBytes: PITWALL_CONFIG.uploadChunkBytes,
      maxFileBytes: PITWALL_CONFIG.maxFileBytes,
      pdfBatchPages: PITWALL_CONFIG.pdfBatchPages,
      acceptedMimeTypes: Array.from(PITWALL_CONFIG.allowedMimeTypes),
    },
  });
});

// -----------------------------------------------------------------------------
// Chunked Resumable Uploads (/api/uploads/*) — Authenticated
// -----------------------------------------------------------------------------
const InitUploadSchema = z.object({
  role: z.enum(['answer_sheet', 'question_paper', 'marking_scheme']),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(80),
  totalSizeBytes: z.number().int().positive(),
  totalChunks: z.number().int().min(1).max(200),
});

apiRouter.post('/uploads/init', express.json({ limit: '64kb' }), requireFirebaseAuth, (req, res, next) => {
  try {
    const parsed = InitUploadSchema.parse(req.body);
    const session = initUploadSession({
      ownerUid: req.authUser!.uid,
      ...parsed,
    });
    logInfo({
      requestId: req.requestId,
      operation: 'uploads.init',
      detail: `${session.role} (${session.totalSizeBytes} bytes, ${session.totalChunks} chunks)`,
    });
    res.status(201).json({
      ok: true,
      upload: {
        uploadId: session.uploadId,
        role: session.role,
        fileName: session.fileName,
        totalChunks: session.totalChunks,
        chunkSizeBytes: PITWALL_CONFIG.uploadChunkBytes,
      },
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.put(
  '/uploads/:uploadId/chunk',
  requireFirebaseAuth,
  express.raw({ type: 'application/octet-stream', limit: '4mb' }),
  (req, res, next) => {
    try {
      const chunkIndex = Number(req.query.index);
      const bodyBuffer = Buffer.isBuffer(req.body) ? req.body : Buffer.from([]);
      if (bodyBuffer.length === 0) {
        throw Object.assign(new Error('Chunk payload is empty.'), { statusCode: 400, code: 'EMPTY_CHUNK' });
      }
      const session = appendUploadChunk({
        uploadId: req.params.uploadId,
        ownerUid: req.authUser!.uid,
        chunkIndex,
        chunkBuffer: bodyBuffer,
      });
      res.status(200).json({
        ok: true,
        uploadId: session.uploadId,
        receivedChunks: session.receivedChunks.length,
        totalChunks: session.totalChunks,
        receivedBytes: session.receivedBytes,
        requestId: req.requestId,
      });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.post('/uploads/:uploadId/complete', requireFirebaseAuth, async (req, res, next) => {
  try {
    const meta = await finalizeUploadSession(req.params.uploadId, req.authUser!.uid);
    logInfo({
      requestId: req.requestId,
      operation: 'uploads.complete',
      detail: `${meta.mimeType}, ${meta.sizeBytes} bytes, ${meta.pageCount} page(s)`,
    });
    res.status(200).json({
      ok: true,
      file: meta,
      requestId: req.requestId,
    });
  } catch (err) {
    next(err);
  }
});

apiRouter.delete('/uploads/:uploadId', requireFirebaseAuth, (req, res, next) => {
  try {
    getOwnedUploadSession(req.params.uploadId, req.authUser!.uid);
    cleanupUploadFile(req.params.uploadId);
    res.status(200).json({ ok: true, deleted: true, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Analysis Jobs (/api/analysis/jobs/*) — Authenticated
// -----------------------------------------------------------------------------
const ExamMetadataSchema = z.object({
  examName: z.string().min(1).max(140),
  classLevel: z.enum(['Class 10', 'Class 12']),
  subject: z.string().min(1).max(80),
  examType: z.string().min(1).max(60),
  examDate: z.string().min(4).max(32),
  durationMinutes: z.number().int().min(1).max(600).nullable().optional(),
  maximumMarks: z.number().positive().max(1000),
  language: z.enum(['en', 'hi']).default('en'),
});

const CreateJobSchema = z.object({
  idempotencyKey: z.string().min(4).max(128),
  inputMode: z.enum(['upload', 'manual']),
  examMetadata: ExamMetadataSchema,
  uploadIds: z
    .object({
      answerSheets: z.array(z.string().min(1)).default([]),
      questionPapers: z.array(z.string().min(1)).default([]),
      markingSchemes: z.array(z.string().min(1)).default([]),
    })
    .optional(),
  manualSections: z
    .array(
      z.object({
        sectionName: z.string().min(1).max(120),
        topic: z.string().max(120).optional(),
        marksObtained: z.number().nullable(),
        maximumMarks: z.number().positive().max(1000),
      })
    )
    .optional(),
  overallObtainedOverride: z.number().nullable().optional(),
});

apiRouter.post('/analysis/jobs', express.json({ limit: '512kb' }), requireFirebaseAuth, async (req, res, next) => {
  try {
    const parsed = CreateJobSchema.parse(req.body);
    const job = await createAndRunAnalysisJob({
      requestId: req.requestId,
      ownerUid: req.authUser!.uid,
      idempotencyKey: parsed.idempotencyKey,
      inputMode: parsed.inputMode,
      examMetadata: parsed.examMetadata,
      uploadIds: parsed.uploadIds,
      manualSections: parsed.manualSections,
      overallObtainedOverride: parsed.overallObtainedOverride,
    });
    res.status(202).json({ ok: true, job, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/analysis/jobs', requireFirebaseAuth, (req, res) => {
  const jobs = listOwnedJobs(req.authUser!.uid);
  res.status(200).json({ ok: true, jobs, requestId: req.requestId });
});

apiRouter.get('/analysis/jobs/:jobId', requireFirebaseAuth, (req, res, next) => {
  try {
    const job = getOwnedJob(req.params.jobId, req.authUser!.uid);
    res.status(200).json({ ok: true, job, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/analysis/jobs/:jobId/retry', requireFirebaseAuth, async (req, res, next) => {
  try {
    const job = await retryOwnedJob(req.params.jobId, req.authUser!.uid, req.requestId);
    res.status(200).json({ ok: true, job, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/analysis/jobs/:jobId/cancel', requireFirebaseAuth, (req, res, next) => {
  try {
    const job = cancelOwnedJob(req.params.jobId, req.authUser!.uid);
    res.status(200).json({ ok: true, job, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

// -----------------------------------------------------------------------------
// Permanent Developer Diagnostics Endpoint (GET /api/diagnostics/run)
// Tests real backend capabilities without ever exposing secrets or PII.
// -----------------------------------------------------------------------------
apiRouter.get('/diagnostics/run', async (req, res) => {
  const checks: DiagnosticCheckResult[] = [];
  const probeGemini = req.query.probeGemini === '1';

  // 1. Backend & JSON Contract
  checks.push({
    id: 'backend_json',
    name: 'Backend API & JSON Response Contract',
    status: 'pass',
    latencyMs: 1,
    detail: `Express API mounted before SPA fallback; responding with application/json (requestId: ${req.requestId}).`,
    timestamp: new Date().toISOString(),
  });

  // 2. Firebase Token Verification
  const authStart = Date.now();
  if (!req.headers.authorization) {
    checks.push({
      id: 'server_auth',
      name: 'Server Firebase ID Token Verification',
      status: 'unverified',
      latencyMs: Date.now() - authStart,
      detail: 'No Authorization Bearer token sent with diagnostic request.',
      guidance: 'Sign in with a student account and re-run diagnostics to verify live token authentication.',
      timestamp: new Date().toISOString(),
    });
  } else {
    try {
      const user = await verifyBearerToken(req.headers.authorization);
      checks.push({
        id: 'server_auth',
        name: 'Server Firebase ID Token Verification',
        status: 'pass',
        latencyMs: Date.now() - authStart,
        detail: `Verified Firebase token on project ${getConfiguredFirebaseProjectId()} (emailVerified=${user.emailVerified}).`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      checks.push({
        id: 'server_auth',
        name: 'Server Firebase ID Token Verification',
        status: 'fail',
        latencyMs: Date.now() - authStart,
        detail: err instanceof Error ? err.message : 'Token verification failed.',
        guidance: 'Sign out and sign in again to refresh your Firebase ID token.',
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 3. Transient Upload Storage & Cleanup Self-Test
  const uploadStart = Date.now();
  try {
    const testUid = `diag_${crypto.randomBytes(4).toString('hex')}`;
    const testDoc = await PDFDocument.create();
    testDoc.addPage([200, 200]).drawText('Diagnostic Test');
    const bytes = Buffer.from(await testDoc.save());

    const session = initUploadSession({
      ownerUid: testUid,
      role: 'answer_sheet',
      fileName: 'diag-probe.pdf',
      mimeType: 'application/pdf',
      totalSizeBytes: bytes.length,
      totalChunks: 1,
    });
    appendUploadChunk({
      uploadId: session.uploadId,
      ownerUid: testUid,
      chunkIndex: 0,
      chunkBuffer: bytes,
    });
    const meta = await finalizeUploadSession(session.uploadId, testUid);
    cleanupUploadFile(session.uploadId);

    checks.push({
      id: 'upload_pipeline',
      name: 'Chunked Upload, Magic-Byte Check & Cleanup',
      status: 'pass',
      latencyMs: Date.now() - uploadStart,
      detail: `Verified chunk write, %PDF signature validation (${meta.sizeBytes} bytes, ${meta.pageCount} page), and temp cleanup.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    checks.push({
      id: 'upload_pipeline',
      name: 'Chunked Upload, Magic-Byte Check & Cleanup',
      status: 'fail',
      latencyMs: Date.now() - uploadStart,
      detail: err instanceof Error ? err.message : 'Upload self-test failed.',
      guidance: 'Check container /tmp write permissions and disk availability.',
      timestamp: new Date().toISOString(),
    });
  }

  // 4. Multi-Page PDF Batching (25-page synthetic test — proves no 20-page truncation)
  const pdfStart = Date.now();
  try {
    const pdfDoc = await PDFDocument.create();
    for (let i = 0; i < 25; i += 1) {
      pdfDoc.addPage([300, 400]).drawText(`Page ${i + 1}`);
    }
    const raw = await pdfDoc.save();
    const batches = await splitPdfIntoPageBatches({
      rawBytes: raw,
      role: 'answer_sheet',
      fileName: 'diag-25p.pdf',
    });
    const lastBatch = batches[batches.length - 1];
    if (lastBatch.endPage !== 25) {
      throw new Error(`Expected 25 pages preserved, got ${lastBatch.endPage}`);
    }
    checks.push({
      id: 'pdf_batching',
      name: 'Multi-Page PDF Batch Extraction (25-Page Test)',
      status: 'pass',
      latencyMs: Date.now() - pdfStart,
      detail: `Split synthetic 25-page PDF into ${batches.length} ordered batches (${PITWALL_CONFIG.pdfBatchPages} pages/batch), preserving Pages 1–25.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    checks.push({
      id: 'pdf_batching',
      name: 'Multi-Page PDF Batch Extraction (25-Page Test)',
      status: 'fail',
      latencyMs: Date.now() - pdfStart,
      detail: err instanceof Error ? err.message : 'PDF batching test failed.',
      timestamp: new Date().toISOString(),
    });
  }

  // 5. Gemini API Configuration & Optional Live Probe
  const geminiStart = Date.now();
  if (!isGeminiConfigured()) {
    checks.push({
      id: 'gemini_connectivity',
      name: `Gemini Server Connectivity (${PITWALL_CONFIG.geminiModel})`,
      status: 'fail',
      latencyMs: Date.now() - geminiStart,
      detail: 'GEMINI_API_KEY is not configured in server environment.',
      guidance: 'Configure GEMINI_API_KEY in AI Studio Settings > Secrets.',
      timestamp: new Date().toISOString(),
    });
  } else if (!probeGemini) {
    checks.push({
      id: 'gemini_connectivity',
      name: `Gemini Server Connectivity (${PITWALL_CONFIG.geminiModel})`,
      status: 'unverified',
      latencyMs: Date.now() - geminiStart,
      detail: `GEMINI_API_KEY is present for model ${PITWALL_CONFIG.geminiModel}. Enable "Include Live Gemini Probe" to send a live API test call.`,
      guidance: 'Run with live Gemini probe enabled when you want to spend 1 lightweight request verifying live quota.',
      timestamp: new Date().toISOString(),
    });
  } else {
    try {
      const ai = getGeminiClient();
      const resp = await ai.models.generateContent({
        model: PITWALL_CONFIG.geminiModel,
        contents: 'Respond with the single word OK.',
      });
      const text = (resp.text ?? '').trim();
      checks.push({
        id: 'gemini_connectivity',
        name: `Gemini Server Connectivity (${PITWALL_CONFIG.geminiModel})`,
        status: text ? 'pass' : 'fail',
        latencyMs: Date.now() - geminiStart,
        detail: text
          ? `Live Gemini response received from ${PITWALL_CONFIG.geminiModel}.`
          : 'Gemini returned an empty response.',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      checks.push({
        id: 'gemini_connectivity',
        name: `Gemini Server Connectivity (${PITWALL_CONFIG.geminiModel})`,
        status: 'fail',
        latencyMs: Date.now() - geminiStart,
        detail: `${classified.code}: ${classified.message}`,
        guidance: 'Check API key validity, model availability, or free-tier rate limits in Settings > Secrets.',
        timestamp: new Date().toISOString(),
      });
    }
  }

  const report: DiagnosticSuiteReport = {
    generatedAt: new Date().toISOString(),
    environment: process.env.NODE_ENV || 'development',
    checks,
  };

  res.status(200).json({ ok: true, report, requestId: req.requestId });
});

// -----------------------------------------------------------------------------
// Strict JSON 404 & Error Handlers (Guarantees /api/* NEVER returns HTML)
// -----------------------------------------------------------------------------
apiRouter.use((req: Request, res: Response) => {
  res.status(404).json({
    ok: false,
    error: {
      code: 'API_ROUTE_NOT_FOUND',
      message: `API route ${req.method} /api${req.path} does not exist.`,
    },
    requestId: req.requestId,
  });
});

apiRouter.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof z.ZodError) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'INVALID_REQUEST_PAYLOAD',
        message: err.issues.map((i) => `${i.path.join('.') || 'body'}: ${i.message}`).join('; '),
      },
      requestId: req.requestId,
    });
    return;
  }

  const statusCode = (err as { statusCode?: number })?.statusCode ?? 500;
  const code = (err as { code?: string })?.code ?? 'INTERNAL_SERVER_ERROR';
  const message = err instanceof Error ? err.message : 'An unexpected server error occurred.';

  logError({
    requestId: req.requestId,
    operation: `api.${req.method}.${req.path}`,
    statusCode,
    errorCode: code,
    detail: message,
  });

  res.status(statusCode).json({
    ok: false,
    error: {
      code,
      message,
    },
    requestId: req.requestId,
  });
});
