import type {
  AnalysisJobResponse,
  DiagnosticSuiteReport,
  DocumentRole,
  ExamMetadata,
  InputMode,
  ManualSectionInput,
  UploadedFileMeta,
} from '../../shared/types';
import { auth } from './firebase';

const DEFAULT_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks for large file support

async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (!user) return {};
  const token = await user.getIdToken();
  return { Authorization: `Bearer ${token}` };
}

/**
 * Validates HTTP response status and guarantees JSON parsing (explicitly detects HTML fallback bugs).
 */
async function parseJsonApiResponse<T>(res: Response, endpoint: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const rawText = await res.text();

  if (!contentType.includes('application/json')) {
    const looksHtml = rawText.trim().startsWith('<!doctype') || rawText.trim().startsWith('<html');
    throw new Error(
      looksHtml
        ? `Received an HTML page instead of JSON from ${endpoint}. Verify that Express /api routes are mounted before the SPA fallback.`
        : `Unexpected non-JSON response (${contentType || 'unknown'}) from ${endpoint}.`
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw new Error(`Malformed JSON payload returned from ${endpoint}.`);
  }

  if (!res.ok || parsed.ok === false) {
    const errObj = parsed.error as { message?: string; code?: string } | undefined;
    const message = errObj?.message || `API request to ${endpoint} failed with HTTP ${res.status}.`;
    throw Object.assign(new Error(message), {
      statusCode: res.status,
      code: errObj?.code || 'API_ERROR',
    });
  }

  return parsed as unknown as T;
}

export interface HealthApiResponse {
  ok: boolean;
  service: string;
  status: string;
  timestamp: string;
  uptimeSeconds: number;
  requestId: string;
  config: {
    geminiConfigured: boolean;
    geminiModel: string;
    analysisVersion: string;
    firebaseConfigured: boolean;
    firebaseProjectId: string | null;
    tempStorageWritable: boolean;
    uploadChunkBytes: number;
    maxFileBytes: number;
    pdfBatchPages: number;
    acceptedMimeTypes: string[];
  };
}

export async function fetchApiHealth(): Promise<HealthApiResponse> {
  const res = await fetch('/api/health', { method: 'GET' });
  return parseJsonApiResponse<HealthApiResponse>(res, '/api/health');
}

/**
 * Chunked resumable file upload supporting large PDFs (>10 MB) and multi-page images
 * with live progress, retry per chunk, and AbortSignal cancellation.
 */
export async function uploadFileInChunks(params: {
  file: File;
  role: DocumentRole;
  signal?: AbortSignal;
  onProgress?: (percent: number, uploadedBytes: number, totalBytes: number) => void;
}): Promise<UploadedFileMeta> {
  const { file, role, signal, onProgress } = params;
  const authHeaders = await getAuthHeaders();
  if (!authHeaders.Authorization) {
    throw new Error('Please sign in before uploading examination papers.');
  }

  const chunkSize = DEFAULT_CHUNK_BYTES;
  const totalChunks = Math.max(1, Math.ceil(file.size / chunkSize));

  // 1. Initialize upload session
  const initRes = await fetch('/api/uploads/init', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify({
      role,
      fileName: file.name,
      mimeType: file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
      totalSizeBytes: file.size,
      totalChunks,
    }),
    signal,
  });

  const initData = await parseJsonApiResponse<{
    upload: { uploadId: string; chunkSizeBytes: number };
  }>(initRes, '/api/uploads/init');
  const uploadId = initData.upload.uploadId;
  const serverChunkSize = initData.upload.chunkSizeBytes || chunkSize;

  // 2. Stream binary chunks sequentially with per-chunk retry
  let uploadedBytes = 0;
  try {
    for (let index = 0; index < totalChunks; index += 1) {
      if (signal?.aborted) {
        await deleteUploadedFile(uploadId).catch(() => {});
        throw new Error('Upload cancelled.');
      }
      const start = index * serverChunkSize;
      const end = Math.min(file.size, start + serverChunkSize);
      const blobSlice = file.slice(start, end);

      let chunkUploaded = false;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const freshHeaders = await getAuthHeaders();
          const chunkRes = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}/chunk?index=${index}`, {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/octet-stream',
              ...freshHeaders,
            },
            body: blobSlice,
            signal,
          });
          await parseJsonApiResponse(chunkRes, `/api/uploads/${uploadId}/chunk`);
          chunkUploaded = true;
          break;
        } catch (err) {
          lastErr = err;
          if (signal?.aborted) break;
          if (attempt < 2) {
            await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
          }
        }
      }
      if (!chunkUploaded) {
        throw lastErr instanceof Error ? lastErr : new Error('Failed to upload file chunk.');
      }

      uploadedBytes = end;
      const pct = Math.min(99, Math.round((uploadedBytes / Math.max(1, file.size)) * 100));
      onProgress?.(pct, uploadedBytes, file.size);
    }

    // 3. Finalize upload (magic-byte check + PDF page count)
    const freshHeaders = await getAuthHeaders();
    const completeRes = await fetch(`/api/uploads/${encodeURIComponent(uploadId)}/complete`, {
      method: 'POST',
      headers: freshHeaders,
      signal,
    });
    const completeData = await parseJsonApiResponse<{ file: UploadedFileMeta }>(
      completeRes,
      `/api/uploads/${uploadId}/complete`
    );
    onProgress?.(100, file.size, file.size);
    return completeData.file;
  } catch (err) {
    await deleteUploadedFile(uploadId).catch(() => {});
    throw err;
  }
}

export async function deleteUploadedFile(uploadId: string): Promise<void> {
  const authHeaders = await getAuthHeaders();
  if (!authHeaders.Authorization) return;
  await fetch(`/api/uploads/${encodeURIComponent(uploadId)}`, {
    method: 'DELETE',
    headers: authHeaders,
  });
}

export async function createAnalysisJob(params: {
  idempotencyKey: string;
  inputMode: InputMode;
  examMetadata: ExamMetadata;
  uploadIds?: {
    answerSheets: string[];
    questionPapers: string[];
    markingSchemes: string[];
  };
  manualSections?: ManualSectionInput[];
  overallObtainedOverride?: number | null;
}): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch('/api/analysis/jobs', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(params),
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, '/api/analysis/jobs');
  return data.job;
}

export async function fetchAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/analysis/jobs/${encodeURIComponent(jobId)}`, {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(
    res,
    `/api/analysis/jobs/${jobId}`
  );
  return data.job;
}

export async function retryAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/analysis/jobs/${encodeURIComponent(jobId)}/retry`, {
    method: 'POST',
    headers: authHeaders,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(
    res,
    `/api/analysis/jobs/${jobId}/retry`
  );
  return data.job;
}

export async function cancelAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const res = await fetch(`/api/analysis/jobs/${encodeURIComponent(jobId)}/cancel`, {
    method: 'POST',
    headers: authHeaders,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(
    res,
    `/api/analysis/jobs/${jobId}/cancel`
  );
  return data.job;
}

export async function runServerDiagnostics(probeGemini: boolean): Promise<DiagnosticSuiteReport> {
  const authHeaders = await getAuthHeaders();
  const url = `/api/diagnostics/run?probeGemini=${probeGemini ? '1' : '0'}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: authHeaders,
  });
  const data = await parseJsonApiResponse<{ report: DiagnosticSuiteReport }>(res, url);
  return data.report;
}
