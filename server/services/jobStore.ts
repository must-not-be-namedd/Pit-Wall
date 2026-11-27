import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { PITWALL_CONFIG } from '../config/gemini';
import { buildManualEntryReport } from '../../shared/reconciliation';
import type {
  AnalysisJobResponse,
  AnalysisJobState,
  ExamMetadata,
  InputMode,
  ManualSectionInput,
} from '../../shared/types';
import { logError, logInfo } from '../utils/logger';
import { analyzeUploadedExamDocuments, classifyGeminiError } from './geminiAnalyzer';
import { cleanupUploadFile, getOwnedUploadSession, type UploadSession } from './uploadManager';

interface StoredAnalysisJob extends AnalysisJobResponse {
  inputMode: InputMode;
  examMetadata: ExamMetadata;
  uploadIds: {
    answerSheets: string[];
    questionPapers: string[];
    markingSchemes: string[];
  };
  manualSections?: ManualSectionInput[];
  overallObtainedOverride?: number | null;
  cancelled?: boolean;
}

const JOBS_DIR = path.resolve(PITWALL_CONFIG.tempRootDir, 'jobs');
const jobs = new Map<string, StoredAnalysisJob>();
const idempotencyIndex = new Map<string, string>(); // `${ownerUid}:${idempotencyKey}` -> jobId

function ensureJobsDir(): void {
  fs.mkdirSync(JOBS_DIR, { recursive: true });
}

function persistJob(job: StoredAnalysisJob): void {
  ensureJobsDir();
  try {
    const safePath = path.resolve(JOBS_DIR, `${job.jobId}.json`);
    if (safePath.startsWith(JOBS_DIR + path.sep)) {
      fs.writeFileSync(safePath, JSON.stringify(job, null, 2));
    }
  } catch {
    // Ephemeral disk write failure is non-fatal
  }
}

function loadExistingJobs(): void {
  ensureJobsDir();
  try {
    const files = fs.readdirSync(JOBS_DIR);
    for (const file of files) {
      if (!file.endsWith('.json')) continue;
      const raw = JSON.parse(fs.readFileSync(path.resolve(JOBS_DIR, file), 'utf8')) as StoredAnalysisJob;
      if (raw && raw.jobId && raw.ownerUid) {
        // Recover interrupted in-flight jobs honestly after server restart
        if (['queued', 'processing', 'validating'].includes(raw.status)) {
          raw.status = 'analysis_failed';
          raw.error = {
            code: 'INTERRUPTED_BY_RESTART',
            message: 'The server restarted while analysis was in progress. Re-upload or retry safely.',
            recoverable: true,
          };
          raw.updatedAt = new Date().toISOString();
        }
        jobs.set(raw.jobId, raw);
        idempotencyIndex.set(`${raw.ownerUid}:${raw.idempotencyKey}`, raw.jobId);
      }
    }
  } catch {
    // Ignore cold start errors
  }
}

loadExistingJobs();

function toPublicResponse(job: StoredAnalysisJob): AnalysisJobResponse {
  return {
    jobId: job.jobId,
    attemptId: job.attemptId,
    idempotencyKey: job.idempotencyKey,
    ownerUid: job.ownerUid,
    status: job.status,
    progress: job.progress,
    retryCount: job.retryCount ?? 0,
    error: job.error ?? null,
    report: job.report ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

function transitionJob(job: StoredAnalysisJob, status: AnalysisJobState, stageLabel: string): void {
  const now = new Date().toISOString();
  job.status = status;
  job.progress.stage = status;
  job.progress.stageLabel = stageLabel;
  job.progress.stageTimestamps[status] = now;
  job.updatedAt = now;
  persistJob(job);
}

export function getOwnedJob(jobId: string, ownerUid: string): AnalysisJobResponse {
  const job = jobs.get(jobId);
  if (!job) {
    throw Object.assign(new Error('Analysis job not found.'), { statusCode: 404, code: 'JOB_NOT_FOUND' });
  }
  if (job.ownerUid !== ownerUid) {
    throw Object.assign(new Error('Forbidden: analysis job does not belong to this account.'), {
      statusCode: 403,
      code: 'JOB_FORBIDDEN',
    });
  }
  return toPublicResponse(job);
}

export function listOwnedJobs(ownerUid: string): AnalysisJobResponse[] {
  return Array.from(jobs.values())
    .filter((j) => j.ownerUid === ownerUid)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 20)
    .map(toPublicResponse);
}

export function cancelOwnedJob(jobId: string, ownerUid: string): AnalysisJobResponse {
  const job = jobs.get(jobId);
  if (!job) {
    throw Object.assign(new Error('Analysis job not found.'), { statusCode: 404, code: 'JOB_NOT_FOUND' });
  }
  if (job.ownerUid !== ownerUid) {
    throw Object.assign(new Error('Forbidden.'), { statusCode: 403, code: 'JOB_FORBIDDEN' });
  }
  if (job.status === 'completed') {
    return toPublicResponse(job);
  }
  job.cancelled = true;
  transitionJob(job, 'cancelled', 'Analysis cancelled by student.');
  for (const id of [
    ...job.uploadIds.answerSheets,
    ...job.uploadIds.questionPapers,
    ...job.uploadIds.markingSchemes,
  ]) {
    cleanupUploadFile(id);
  }
  return toPublicResponse(job);
}

/**
 * Records the client's Firestore persistence outcome (`completed` vs `persistence_failed`)
 * so browser refreshes can recover an unpersisted report without re-running Gemini.
 */
export function recordJobPersistenceOutcome(params: {
  jobId: string;
  ownerUid: string;
  persisted: boolean;
  errorMessage?: string;
}): AnalysisJobResponse {
  const job = jobs.get(params.jobId);
  if (!job) {
    throw Object.assign(new Error('Analysis job not found.'), { statusCode: 404, code: 'JOB_NOT_FOUND' });
  }
  if (job.ownerUid !== params.ownerUid) {
    throw Object.assign(new Error('Forbidden.'), { statusCode: 403, code: 'JOB_FORBIDDEN' });
  }

  if (params.persisted) {
    job.error = null;
    transitionJob(job, 'completed', 'Evidence-backed report saved to Firestore');
  } else {
    const msg =
      params.errorMessage?.slice(0, 260) ||
      'Validated report generated, but Firestore persistence failed. Retry saving safely without re-analysing.';
    job.error = {
      code: 'PERSISTENCE_FAILED',
      message: msg,
      recoverable: true,
    };
    transitionJob(job, 'persistence_failed', msg);
  }
  return toPublicResponse(job);
}

/**
 * Creates (or deduplicates via idempotencyKey) an analysis job and starts genuine backend processing.
 */
export async function createAndRunAnalysisJob(params: {
  requestId: string;
  ownerUid: string;
  idempotencyKey: string;
  inputMode: InputMode;
  examMetadata: ExamMetadata;
  uploadIds?: {
    answerSheets: string[];
    questionPapers?: string[];
    markingSchemes?: string[];
  };
  manualSections?: ManualSectionInput[];
  overallObtainedOverride?: number | null;
}): Promise<AnalysisJobResponse> {
  const idemComposite = `${params.ownerUid}:${params.idempotencyKey}`;
  const existingJobId = idempotencyIndex.get(idemComposite);
  if (existingJobId) {
    const existing = jobs.get(existingJobId);
    if (
      existing &&
      !['analysis_failed', 'validation_failed', 'upload_failed', 'cancelled'].includes(existing.status)
    ) {
      logInfo({
        requestId: params.requestId,
        jobId: existing.jobId,
        operation: 'analysis.job.idempotent_hit',
        detail: `Returning existing job (${existing.status}) for idempotencyKey`,
      });
      return toPublicResponse(existing);
    }
  }

  const now = new Date().toISOString();
  const jobId = `job_${crypto.randomBytes(10).toString('hex')}`;
  const attemptId = `att_${crypto.randomBytes(10).toString('hex')}`;

  const uploadIds = {
    answerSheets: params.uploadIds?.answerSheets ?? [],
    questionPapers: params.uploadIds?.questionPapers ?? [],
    markingSchemes: params.uploadIds?.markingSchemes ?? [],
  };

  // Validate upload ownership up front for upload mode
  let totalPages = 0;
  if (params.inputMode === 'upload') {
    if (uploadIds.answerSheets.length === 0) {
      throw Object.assign(new Error('Upload at least one marked answer sheet before starting analysis.'), {
        statusCode: 400,
        code: 'MISSING_ANSWER_SHEET',
      });
    }
    for (const id of [...uploadIds.answerSheets, ...uploadIds.questionPapers, ...uploadIds.markingSchemes]) {
      const session = getOwnedUploadSession(id, params.ownerUid);
      if (session.status !== 'ready') {
        throw Object.assign(new Error(`File "${session.fileName}" has not finished uploading.`), {
          statusCode: 400,
          code: 'UPLOAD_NOT_READY',
        });
      }
      if (uploadIds.answerSheets.includes(id)) {
        totalPages += session.pageCount;
      }
    }
  }

  const job: StoredAnalysisJob = {
    jobId,
    attemptId,
    idempotencyKey: params.idempotencyKey,
    ownerUid: params.ownerUid,
    inputMode: params.inputMode,
    examMetadata: params.examMetadata,
    uploadIds,
    manualSections: params.manualSections,
    overallObtainedOverride: params.overallObtainedOverride,
    retryCount: 0,
    status: 'created',
    progress: {
      stage: 'created',
      stageLabel: 'Examination attempt created',
      pagesTotal: totalPages,
      pagesProcessed: 0,
      batchesTotal:
        params.inputMode === 'upload'
          ? Math.max(1, Math.ceil(totalPages / PITWALL_CONFIG.pdfBatchPages))
          : 1,
      batchesCompleted: 0,
      stageTimestamps: {
        created: now,
        uploading: now,
      },
    },
    error: null,
    report: null,
    createdAt: now,
    updatedAt: now,
  };

  jobs.set(jobId, job);
  idempotencyIndex.set(idemComposite, jobId);
  persistJob(job);

  if (params.inputMode === 'manual') {
    executeManualJob(job, params.requestId);
    return toPublicResponse(job);
  }

  transitionJob(job, 'uploaded', 'Uploaded papers verified and ready for analysis');
  transitionJob(job, 'queued', 'Queued for multimodal Gemini analysis');

  // Execute asynchronously so polling reflects genuine stage transitions & handles large multi-batch PDFs
  void executeUploadAnalysisJob(job, params.requestId);

  return toPublicResponse(job);
}

export async function retryOwnedJob(
  jobId: string,
  ownerUid: string,
  requestId: string
): Promise<AnalysisJobResponse> {
  const job = jobs.get(jobId);
  if (!job) {
    throw Object.assign(new Error('Analysis job not found.'), { statusCode: 404, code: 'JOB_NOT_FOUND' });
  }
  if (job.ownerUid !== ownerUid) {
    throw Object.assign(new Error('Forbidden.'), { statusCode: 403, code: 'JOB_FORBIDDEN' });
  }
  // If report was already generated (completed or persistence_failed), return it idempotently so client can save without re-calling Gemini!
  if ((job.status === 'completed' || job.status === 'persistence_failed' || job.status === 'saving') && job.report) {
    return toPublicResponse(job);
  }
  if (job.status === 'processing' || job.status === 'queued') {
    return toPublicResponse(job);
  }

  job.cancelled = false;
  job.error = null;
  job.retryCount = (job.retryCount ?? 0) + 1;

  if (job.inputMode === 'manual') {
    executeManualJob(job, requestId);
    return toPublicResponse(job);
  }

  // Verify transient upload files are still present
  try {
    for (const id of [
      ...job.uploadIds.answerSheets,
      ...job.uploadIds.questionPapers,
      ...job.uploadIds.markingSchemes,
    ]) {
      getOwnedUploadSession(id, ownerUid);
    }
  } catch {
    job.error = {
      code: 'TRANSIENT_FILES_EXPIRED',
      message: 'Transient uploaded files were already cleaned up. Please re-upload your paper to run a fresh analysis.',
      recoverable: false,
    };
    transitionJob(job, 'upload_failed', job.error.message);
    throw Object.assign(new Error(job.error.message), { statusCode: 410, code: 'TRANSIENT_FILES_EXPIRED' });
  }

  transitionJob(job, 'queued', `Re-queued for multimodal Gemini analysis (Retry #${job.retryCount})`);
  void executeUploadAnalysisJob(job, requestId);
  return toPublicResponse(job);
}

function executeManualJob(job: StoredAnalysisJob, requestId: string): void {
  const start = Date.now();
  try {
    transitionJob(job, 'validating', 'Validating manual marks and computing deterministic totals');
    const report = buildManualEntryReport({
      attemptId: job.attemptId,
      idempotencyKey: job.idempotencyKey,
      analysisVersion: PITWALL_CONFIG.analysisVersion,
      examMetadata: job.examMetadata,
      manualSections: job.manualSections ?? [],
      overallObtainedOverride: job.overallObtainedOverride,
    });
    job.progress.batchesCompleted = 1;
    transitionJob(job, 'saving', 'Report validated — persisting to Firestore');
    job.report = report;
    transitionJob(job, 'completed', 'Manual debrief ready');
    logInfo({
      requestId,
      jobId: job.jobId,
      operation: 'analysis.manual.completed',
      durationMs: Date.now() - start,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Manual marks validation failed.';
    job.error = { code: 'VALIDATION_FAILED', message, recoverable: true };
    transitionJob(job, 'validation_failed', message);
  }
}

async function executeUploadAnalysisJob(job: StoredAnalysisJob, requestId: string): Promise<void> {
  const start = Date.now();
  const allUploadIds = [
    ...job.uploadIds.answerSheets,
    ...job.uploadIds.questionPapers,
    ...job.uploadIds.markingSchemes,
  ];
  let succeeded = false;

  try {
    const answerSheets: UploadSession[] = job.uploadIds.answerSheets.map((id) =>
      getOwnedUploadSession(id, job.ownerUid)
    );
    const questionPapers: UploadSession[] = job.uploadIds.questionPapers.map((id) =>
      getOwnedUploadSession(id, job.ownerUid)
    );
    const markingSchemes: UploadSession[] = job.uploadIds.markingSchemes.map((id) =>
      getOwnedUploadSession(id, job.ownerUid)
    );

    transitionJob(job, 'processing', 'Preparing ordered page batches for Gemini multimodal analysis');

    const report = await analyzeUploadedExamDocuments({
      requestId,
      jobId: job.jobId,
      attemptId: job.attemptId,
      idempotencyKey: job.idempotencyKey,
      examMetadata: job.examMetadata,
      answerSheets,
      questionPapers,
      markingSchemes,
      isCancelled: () => Boolean(job.cancelled),
      onProgress: (update) => {
        job.progress.pagesTotal = update.pagesTotal;
        job.progress.pagesProcessed = update.pagesProcessed;
        job.progress.batchesTotal = update.batchesTotal;
        job.progress.batchesCompleted = update.batchesCompleted;
        job.progress.stageLabel = update.stageLabel;
        job.updatedAt = new Date().toISOString();
        persistJob(job);
      },
    });

    if (job.cancelled) {
      transitionJob(job, 'cancelled', 'Analysis cancelled by student.');
      return;
    }

    transitionJob(job, 'validating', 'Verifying structured schema and deterministic mark reconciliation');
    if (!report || !report.attemptSummary) {
      throw Object.assign(new Error('Validated report was missing required attemptSummary.'), {
        code: 'VALIDATION_FAILED',
        recoverable: true,
      });
    }

    transitionJob(job, 'saving', 'Validated report ready — persisting to Firestore');
    job.report = report;
    transitionJob(job, 'completed', 'Evidence-backed evaluation complete');
    succeeded = true;

    logInfo({
      requestId,
      jobId: job.jobId,
      operation: 'analysis.upload.completed',
      modelId: report.modelId ?? PITWALL_CONFIG.geminiModel,
      durationMs: Date.now() - start,
      detail: `Processed ${report.counts.pagesProcessed} pages across ${report.counts.batchesProcessed} batch(es)`,
    });
  } catch (err) {
    const code = (err as { code?: string })?.code;
    if (code === 'CANCELLED' || job.cancelled) {
      transitionJob(job, 'cancelled', 'Analysis cancelled by student.');
    } else if (code === 'VALIDATION_FAILED') {
      job.error = {
        code: 'VALIDATION_FAILED',
        message: err instanceof Error ? err.message : 'Report validation failed.',
        recoverable: true,
      };
      transitionJob(job, 'validation_failed', job.error.message);
    } else {
      const classified = classifyGeminiError(err);
      job.error = classified;
      transitionJob(job, 'analysis_failed', classified.message);
      logError({
        requestId,
        jobId: job.jobId,
        operation: 'analysis.upload.failed',
        modelId: PITWALL_CONFIG.geminiModel,
        durationMs: Date.now() - start,
        errorCode: classified.code,
        detail: classified.message,
      });
    }
  } finally {
    // Discard transient bytes immediately after successful completion or cancellation (V1 privacy guarantee).
    // On recoverable failure, files stay briefly available for retry until TTL cleanup.
    if (succeeded || job.cancelled) {
      for (const id of allUploadIds) {
        cleanupUploadFile(id);
      }
    }
  }
}
