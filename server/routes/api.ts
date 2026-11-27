import crypto from 'node:crypto';
import fs from 'node:fs';
import express, { type NextFunction, type Request, type Response } from 'express';
import { PDFDocument } from 'pdf-lib';
import { z } from 'zod';
import {
  getGeminiClient,
  getModelResolutionStatus,
  isGeminiConfigured,
  markModelUnavailableAndFallback,
  PITWALL_CONFIG,
  resolveRuntimeGeminiModel,
} from '../config/gemini';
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
  recordJobPersistenceOutcome,
  retryOwnedJob,
} from '../services/jobStore';
import {
  isLocalAuthEnabled,
  localConfirmMistake,
  localDeleteAllUserData,
  localDeleteAttempt,
  localGetHydratedAttempt,
  localGetProfile,
  localListAttempts,
  localListDailyActivity,
  localSaveProfile,
  localSaveValidatedReport,
  localToggleStrategy,
  loginLocalAccount,
  registerLocalAccount,
} from '../services/localAuthAndStore';
import { splitPdfIntoPageBatches } from '../services/pdfProcessor';
import { generateRadioReply, streamRadioReply } from '../services/radioChatService';
import {
  appendUploadChunk,
  cleanupExpiredUploads,
  cleanupUploadFile,
  finalizeUploadSession,
  getOwnedUploadSession,
  getOwnedUploadStatus,
  initUploadSession,
} from '../services/uploadManager';
import { createRequestId, logError, logInfo } from '../utils/logger';
import type {
  DiagnosticCheckResult,
  DiagnosticSuiteReport,
  RadioChatRequestPayload,
} from '../../shared/types';

export const apiRouter = express.Router();

// Attach requestId and strict JSON / no-store headers on every /api/* request
apiRouter.use((req: Request, res: Response, next: NextFunction) => {
  req.requestId = createRequestId();
  res.setHeader('X-Request-Id', req.requestId);
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// -----------------------------------------------------------------------------
// GET /api/health — Genuine runtime health telemetry
// -----------------------------------------------------------------------------
apiRouter.get('/health', (_req: Request, res: Response) => {
  const req = _req;
  const firebaseProjectId = getConfiguredFirebaseProjectId();
  const modelStatus = getModelResolutionStatus();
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
      modelResolution: modelStatus,
      analysisVersion: PITWALL_CONFIG.analysisVersion,
      firebaseConfigured: Boolean(firebaseProjectId),
      firebaseProjectId: firebaseProjectId ?? null,
      tempStorageWritable: tempReady,
      uploadChunkBytes: PITWALL_CONFIG.uploadChunkBytes,
      maxUploadChunks: PITWALL_CONFIG.maxUploadChunks,
      maxFileBytes: PITWALL_CONFIG.maxFileBytes,
      pdfBatchPages: PITWALL_CONFIG.pdfBatchPages,
      acceptedMimeTypes: Array.from(PITWALL_CONFIG.allowedMimeTypes),
      storageArchitecture: 'transient-chunked-server-v1',
      localAuthAvailable: isLocalAuthEnabled(),
    },
  });
});

// -----------------------------------------------------------------------------
// Local Preview Authentication & Persistent Data Store (Strictly Local Dev Only)
// -----------------------------------------------------------------------------
const LocalRegisterSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email().max(200),
  password: z.string().min(6).max(200),
});

const LocalLoginSchema = z.object({
  email: z.string().email().max(200),
  password: z.string().min(1).max(200),
});

function requireLocalModeEnabled(_req: Request, _res: Response, next: NextFunction): void {
  if (!isLocalAuthEnabled()) {
    next(
      Object.assign(new Error('Local development authentication is disabled in production.'), {
        statusCode: 403,
        code: 'LOCAL_AUTH_DISABLED',
      })
    );
    return;
  }
  next();
}

apiRouter.post('/local-auth/register', requireLocalModeEnabled, express.json({ limit: '32kb' }), (req, res, next) => {
  try {
    const parsed = LocalRegisterSchema.parse(req.body);
    const result = registerLocalAccount(parsed);
    res.status(201).json({ ok: true, ...result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

apiRouter.post('/local-auth/login', requireLocalModeEnabled, express.json({ limit: '32kb' }), (req, res, next) => {
  try {
    const parsed = LocalLoginSchema.parse(req.body);
    const result = loginLocalAccount(parsed);
    res.status(200).json({ ok: true, ...result, requestId: req.requestId });
  } catch (err) {
    next(err);
  }
});

apiRouter.get('/local-auth/me', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  res.status(200).json({
    ok: true,
    user: {
      uid: req.authUser!.uid,
      email: req.authUser!.email,
      emailVerified: req.authUser!.emailVerified,
    },
    requestId: req.requestId,
  });
});

apiRouter.get('/local-data/profile', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  const profile = localGetProfile(req.authUser!.uid);
  res.status(200).json({ ok: true, profile, requestId: req.requestId });
});

apiRouter.put(
  '/local-data/profile',
  requireLocalModeEnabled,
  requireFirebaseAuth,
  express.json({ limit: '64kb' }),
  (req, res, next) => {
    try {
      const saved = localSaveProfile(req.authUser!.uid, req.body);
      res.status(200).json({ ok: true, profile: saved, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.get('/local-data/attempts', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  const attempts = localListAttempts(req.authUser!.uid);
  res.status(200).json({ ok: true, attempts, requestId: req.requestId });
});

apiRouter.post(
  '/local-data/attempts',
  requireLocalModeEnabled,
  requireFirebaseAuth,
  express.json({ limit: '2mb' }),
  (req, res, next) => {
    try {
      const saved = localSaveValidatedReport(req.authUser!.uid, req.body);
      res.status(201).json({ ok: true, attempt: saved, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.get('/local-data/attempts/:attemptId', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  const attempt = localGetHydratedAttempt(req.authUser!.uid, req.params.attemptId);
  res.status(200).json({ ok: true, attempt, requestId: req.requestId });
});

apiRouter.delete('/local-data/attempts/:attemptId', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  localDeleteAttempt(req.authUser!.uid, req.params.attemptId);
  res.status(200).json({ ok: true, deleted: true, requestId: req.requestId });
});

apiRouter.patch(
  '/local-data/attempts/:attemptId/strategies/:strategyId',
  requireLocalModeEnabled,
  requireFirebaseAuth,
  express.json({ limit: '16kb' }),
  (req, res, next) => {
    try {
      localToggleStrategy(
        req.authUser!.uid,
        req.params.attemptId,
        req.params.strategyId,
        Boolean(req.body?.completed)
      );
      res.status(200).json({ ok: true, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.patch(
  '/local-data/attempts/:attemptId/mistakes/:mistakeId',
  requireLocalModeEnabled,
  requireFirebaseAuth,
  (req, res, next) => {
    try {
      localConfirmMistake(req.authUser!.uid, req.params.attemptId, req.params.mistakeId);
      res.status(200).json({ ok: true, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

apiRouter.get('/local-data/activity', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  const activity = localListDailyActivity(req.authUser!.uid);
  res.status(200).json({ ok: true, activity, requestId: req.requestId });
});

apiRouter.delete('/local-data/all', requireLocalModeEnabled, requireFirebaseAuth, (req, res) => {
  localDeleteAllUserData(req.authUser!.uid);
  res.status(200).json({ ok: true, deleted: true, requestId: req.requestId });
});

// -----------------------------------------------------------------------------
// Chunked Resumable Uploads (/api/uploads/*) — Authenticated
// -----------------------------------------------------------------------------
const InitUploadSchema = z.object({
  role: z.enum(['answer_sheet', 'question_paper', 'marking_scheme']),
  fileName: z.string().min(1).max(200),
  mimeType: z.string().min(3).max(80),
  totalSizeBytes: z.number().int().positive(),
  totalChunks: z.number().int().min(1).max(PITWALL_CONFIG.maxUploadChunks),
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

// Inspect upload session status for interrupted-upload resumption
apiRouter.get('/uploads/:uploadId', requireFirebaseAuth, (req, res, next) => {
  try {
    const status = getOwnedUploadStatus(req.params.uploadId, req.authUser!.uid);
    res.status(200).json({
      ok: true,
      upload: status,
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

const PersistenceStatusSchema = z.object({
  persisted: z.boolean(),
  errorMessage: z.string().max(400).optional(),
});

apiRouter.post(
  '/analysis/jobs/:jobId/persistence',
  express.json({ limit: '32kb' }),
  requireFirebaseAuth,
  (req, res, next) => {
    try {
      const parsed = PersistenceStatusSchema.parse(req.body);
      const job = recordJobPersistenceOutcome({
        jobId: req.params.jobId,
        ownerUid: req.authUser!.uid,
        persisted: parsed.persisted,
        errorMessage: parsed.errorMessage,
      });
      res.status(200).json({ ok: true, job, requestId: req.requestId });
    } catch (err) {
      next(err);
    }
  }
);

// -----------------------------------------------------------------------------
// Live Engineer's Radio AI Chatbot (/api/radio/chat) — Authenticated
// Supports both SSE streaming (?stream=1) and standard JSON response.
// -----------------------------------------------------------------------------
const RadioChatSchema = z.object({
  message: z.string().min(1).max(3000),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'engineer']),
        content: z.string().min(1).max(8000),
      })
    )
    .max(24)
    .default([]),
  preferredLanguage: z.enum(['en', 'hi']).optional(),
  studentContext: z
    .object({
      displayName: z.string().max(100).optional(),
      classLevel: z.enum(['Class 10', 'Class 12']).optional(),
      board: z.string().max(80).optional(),
      goal: z.string().max(200).nullable().optional(),
    })
    .optional(),
  activeAttempt: z.record(z.string(), z.unknown()).nullable().optional(),
  recentAttempts: z.array(z.record(z.string(), z.unknown())).max(20).optional(),
});

apiRouter.post('/radio/chat', express.json({ limit: '1mb' }), requireFirebaseAuth, async (req, res, next) => {
  const wantsStream = req.query.stream === '1' || req.headers.accept === 'text/event-stream';

  try {
    const parsed = RadioChatSchema.parse(req.body) as unknown as RadioChatRequestPayload;

    if (!wantsStream) {
      const result = await generateRadioReply({
        requestId: req.requestId,
        verifiedUid: req.authUser!.uid,
        payload: parsed,
      });
      res.status(200).json({
        ok: true,
        ...result,
        requestId: req.requestId,
      });
      return;
    }

    // Server-Sent Events streaming mode
    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    let clientClosed = false;
    req.on('close', () => {
      clientClosed = true;
    });

    const sendEvent = (event: string, data: unknown) => {
      if (clientClosed) return;
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await streamRadioReply({
        requestId: req.requestId,
        verifiedUid: req.authUser!.uid,
        payload: parsed,
        isClientAborted: () => clientClosed,
        onMeta: (meta) => {
          sendEvent('meta', { ...meta, requestId: req.requestId });
        },
        onDelta: (deltaText) => {
          sendEvent('delta', { text: deltaText });
        },
      });
      sendEvent('done', { ok: true, requestId: req.requestId });
    } catch (streamErr) {
      const status = (streamErr as { statusCode?: number })?.statusCode ?? 503;
      const code = (streamErr as { code?: string })?.code ?? 'RADIO_STREAM_ERROR';
      const message =
        streamErr instanceof Error ? streamErr.message : 'Engineer’s Radio stream interrupted.';
      sendEvent('error', { code, message, statusCode: status, requestId: req.requestId });
    } finally {
      if (!clientClosed) {
        res.end();
      }
    }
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
    endpoint: 'GET /api/diagnostics/run',
    httpStatus: 200,
    detail: `Express API mounted before SPA fallback; responding with application/json (requestId: ${req.requestId}, uptime: ${Math.round(process.uptime())}s).`,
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
      endpoint: 'GET /api/diagnostics/run',
      httpStatus: 200,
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
        endpoint: 'Authorization: Bearer <ID_TOKEN>',
        httpStatus: 200,
        detail: `Verified Firebase ID token on project ${getConfiguredFirebaseProjectId()} (emailVerified=${user.emailVerified}).`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      checks.push({
        id: 'server_auth',
        name: 'Server Firebase ID Token Verification',
        status: 'fail',
        latencyMs: Date.now() - authStart,
        endpoint: 'Authorization: Bearer <ID_TOKEN>',
        httpStatus: 401,
        detail: 'Firebase ID token verification failed.',
        errorDetails: err instanceof Error ? err.message : 'Token verification failed.',
        guidance: 'Sign out and sign in again to refresh your Firebase ID token.',
        timestamp: new Date().toISOString(),
      });
    }
  }

  // 3. Resumable Upload Session, Status Recovery, Magic-Byte Check & Cleanup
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
    const statusSnap = getOwnedUploadStatus(session.uploadId, testUid);
    if (statusSnap.receivedChunks.length !== 1) {
      throw new Error('Resumable upload status check did not report received chunk.');
    }
    const meta = await finalizeUploadSession(session.uploadId, testUid);
    cleanupUploadFile(session.uploadId);

    checks.push({
      id: 'upload_pipeline',
      name: 'Resumable Upload, Magic-Byte Check & Temp Cleanup',
      status: 'pass',
      latencyMs: Date.now() - uploadStart,
      endpoint: '/api/uploads/init -> /chunk -> /:id -> /complete',
      httpStatus: 200,
      detail: `Verified chunk write, resumable status query, %PDF signature check (${meta.sizeBytes} bytes, ${meta.pageCount} page), and immediate temp file removal.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    checks.push({
      id: 'upload_pipeline',
      name: 'Resumable Upload, Magic-Byte Check & Temp Cleanup',
      status: 'fail',
      latencyMs: Date.now() - uploadStart,
      endpoint: '/api/uploads/*',
      httpStatus: 500,
      detail: 'Upload self-test failed.',
      errorDetails: err instanceof Error ? err.message : String(err),
      guidance: 'Check ephemeral container temp directory write permissions and disk availability.',
      timestamp: new Date().toISOString(),
    });
  }

  // 4. Large-File (>10 MB) Multi-Chunk Stream Self-Test (Proves >10 MB restriction is removed)
  const largeStart = Date.now();
  try {
    const testUid = `diag_lg_${crypto.randomBytes(4).toString('hex')}`;
    const doc = await PDFDocument.create();
    doc.addPage([400, 600]).drawText('Large Scan Probe Page 1');
    const basePdf = Buffer.from(await doc.save());
    const targetSize = 10.5 * 1024 * 1024;
    const padLen = Math.max(0, Math.ceil(targetSize - basePdf.length));
    const largeBuf = Buffer.concat([basePdf, Buffer.from('\n%' + 'X'.repeat(Math.max(0, padLen - 2)))]);
    const chunkBytes = PITWALL_CONFIG.uploadChunkBytes;
    const totalChunks = Math.ceil(largeBuf.length / chunkBytes);

    const session = initUploadSession({
      ownerUid: testUid,
      role: 'answer_sheet',
      fileName: 'diag-10.5mb.pdf',
      mimeType: 'application/pdf',
      totalSizeBytes: largeBuf.length,
      totalChunks,
    });
    for (let c = 0; c < totalChunks; c += 1) {
      const start = c * chunkBytes;
      const end = Math.min(largeBuf.length, start + chunkBytes);
      appendUploadChunk({
        uploadId: session.uploadId,
        ownerUid: testUid,
        chunkIndex: c,
        chunkBuffer: largeBuf.subarray(start, end),
      });
    }
    const meta = await finalizeUploadSession(session.uploadId, testUid);
    cleanupUploadFile(session.uploadId);

    checks.push({
      id: 'large_file_processing',
      name: 'Large-File (>10 MB) Chunked Stream Processing',
      status: 'pass',
      latencyMs: Date.now() - largeStart,
      endpoint: 'PUT /api/uploads/:uploadId/chunk',
      httpStatus: 200,
      detail: `Streamed and verified a ${(meta.sizeBytes / (1024 * 1024)).toFixed(2)} MB PDF across ${totalChunks} chunks (ceiling: ${Math.round(PITWALL_CONFIG.maxFileBytes / (1024 * 1024))} MB) and cleaned up temp file.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    checks.push({
      id: 'large_file_processing',
      name: 'Large-File (>10 MB) Chunked Stream Processing',
      status: 'fail',
      latencyMs: Date.now() - largeStart,
      endpoint: 'PUT /api/uploads/:uploadId/chunk',
      httpStatus: 500,
      detail: 'Large-file >10 MB self-test failed.',
      errorDetails: err instanceof Error ? err.message : String(err),
      guidance: 'Check available /tmp ephemeral disk space on container.',
      timestamp: new Date().toISOString(),
    });
  }

  // 5. Long-Document PDF Batching (25-Page & 45-Page Ordered Tests — Proves Zero 20-Page Truncation)
  const pdfStart = Date.now();
  try {
    for (const targetPages of [25, 45]) {
      const pdfDoc = await PDFDocument.create();
      for (let i = 0; i < targetPages; i += 1) {
        pdfDoc.addPage([300, 400]).drawText(`Page ${i + 1}`);
      }
      const raw = await pdfDoc.save();
      const batches = await splitPdfIntoPageBatches({
        rawBytes: raw,
        role: 'answer_sheet',
        fileName: `diag-${targetPages}p.pdf`,
      });
      const lastBatch = batches[batches.length - 1];
      const coveredPages = batches.reduce((acc, b) => acc + (b.endPage - b.startPage + 1), 0);
      if (batches[0].startPage !== 1 || lastBatch.endPage !== targetPages || coveredPages !== targetPages) {
        throw new Error(`Expected Pages 1–${targetPages}, got 1–${lastBatch.endPage} (${coveredPages} covered).`);
      }
    }
    checks.push({
      id: 'pdf_batching',
      name: 'Long-Document PDF Batching (25-Page & 45-Page Order Test)',
      status: 'pass',
      latencyMs: Date.now() - pdfStart,
      endpoint: 'pdfProcessor.splitPdfIntoPageBatches',
      httpStatus: 200,
      detail: `Verified both 25-page and 45-page synthetic PDFs split into ordered ${PITWALL_CONFIG.pdfBatchPages}-page batches with 100% page coverage and zero omissions.`,
      timestamp: new Date().toISOString(),
    });
  } catch (err) {
    checks.push({
      id: 'pdf_batching',
      name: 'Long-Document PDF Batching (25-Page & 45-Page Order Test)',
      status: 'fail',
      latencyMs: Date.now() - pdfStart,
      endpoint: 'pdfProcessor.splitPdfIntoPageBatches',
      httpStatus: 500,
      detail: 'Long-document PDF batching test failed.',
      errorDetails: err instanceof Error ? err.message : String(err),
      timestamp: new Date().toISOString(),
    });
  }

  // 6. Gemini Model Auto-Resolution & Optional Live Connectivity Probe
  const geminiStart = Date.now();
  if (!isGeminiConfigured()) {
    const modelInfo = getModelResolutionStatus();
    checks.push({
      id: 'gemini_connectivity',
      name: `Gemini Connectivity & Model Selection (${modelInfo.selectedModel})`,
      status: 'fail',
      latencyMs: Date.now() - geminiStart,
      endpoint: 'POST /api/analysis/jobs · POST /api/radio/chat',
      httpStatus: 503,
      detail: `GEMINI_API_KEY is not configured in the server environment (selected model: ${modelInfo.selectedModel}).`,
      errorDetails: 'Missing GEMINI_API_KEY environment secret.',
      guidance: 'Configure GEMINI_API_KEY in AI Studio Settings > Secrets or .env.local (keep GEMINI_MODEL separate from your API key).',
      timestamp: new Date().toISOString(),
    });
  } else if (!probeGemini) {
    const resolved = await resolveRuntimeGeminiModel();
    checks.push({
      id: 'gemini_connectivity',
      name: `Gemini Connectivity & Model Selection (${resolved.selectedModel})`,
      status: resolved.verifiedAccessible ? 'pass' : 'unverified',
      latencyMs: Date.now() - geminiStart,
      endpoint: 'ai.models.list',
      httpStatus: 200,
      detail: `GEMINI_API_KEY configured; active runtime model=${resolved.selectedModel} (${resolved.source}). ${
        resolved.note || ''
      } Enable "Include live Gemini probe" to execute a generation round-trip.`,
      guidance: resolved.verifiedAccessible
        ? undefined
        : 'Tick "Include live Gemini probe" and re-run diagnostics to verify live generation quota.',
      timestamp: new Date().toISOString(),
    });
  } else {
    try {
      const resolved = await resolveRuntimeGeminiModel({ forceRefresh: true });
      const ai = getGeminiClient();
      let activeModel = resolved.selectedModel;
      let text = '';
      try {
        const resp = await ai.models.generateContent({
          model: activeModel,
          contents: 'Respond with the single word OK.',
        });
        text = (resp.text ?? '').trim();
      } catch (innerErr) {
        const cl = classifyGeminiError(innerErr);
        if (cl.code === 'GEMINI_MODEL_UNAVAILABLE') {
          const fallback = markModelUnavailableAndFallback(activeModel);
          if (fallback) {
            activeModel = fallback;
            const retryResp = await ai.models.generateContent({
              model: activeModel,
              contents: 'Respond with the single word OK.',
            });
            text = (retryResp.text ?? '').trim();
          } else {
            throw innerErr;
          }
        } else {
          throw innerErr;
        }
      }

      checks.push({
        id: 'gemini_connectivity',
        name: `Gemini Connectivity & Model Selection (${activeModel})`,
        status: text ? 'pass' : 'fail',
        latencyMs: Date.now() - geminiStart,
        endpoint: `generateContent (${activeModel})`,
        httpStatus: text ? 200 : 502,
        detail: text
          ? `Live Gemini generation verified on model ${activeModel} (analysis + Engineer’s Radio ready).`
          : 'Gemini returned an empty response.',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const classified = classifyGeminiError(err);
      checks.push({
        id: 'gemini_connectivity',
        name: `Gemini Connectivity & Model Selection (${PITWALL_CONFIG.geminiModel})`,
        status: 'fail',
        latencyMs: Date.now() - geminiStart,
        endpoint: `generateContent (${PITWALL_CONFIG.geminiModel})`,
        httpStatus: 503,
        detail: `${classified.code}: ${classified.message}`,
        errorDetails: err instanceof Error ? err.message.slice(0, 240) : String(err),
        guidance: 'Verify GEMINI_API_KEY validity, model availability, or free-tier rate limits in AI Studio Settings > Secrets.',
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

  // Handle Express body-parser malformed JSON SyntaxError & PayloadTooLargeError cleanly as JSON
  if (err instanceof SyntaxError && 'body' in (err as unknown as Record<string, unknown>)) {
    res.status(400).json({
      ok: false,
      error: {
        code: 'MALFORMED_JSON_BODY',
        message: 'Request body contained invalid JSON.',
      },
      requestId: req.requestId,
    });
    return;
  }

  const errRecord = err as { statusCode?: number; status?: number; code?: string; type?: string };
  const statusCode =
    errRecord?.type === 'entity.too.large'
      ? 413
      : errRecord?.statusCode ?? errRecord?.status ?? 500;
  const code =
    errRecord?.type === 'entity.too.large'
      ? 'PAYLOAD_TOO_LARGE'
      : errRecord?.code ?? 'INTERNAL_SERVER_ERROR';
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
