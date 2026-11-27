import type {
  AnalysisJobResponse,
  DiagnosticSuiteReport,
  DocumentRole,
  ExamMetadata,
  InputMode,
  ManualSectionInput,
  ModelResolutionStatus,
  RadioChatRequestPayload,
  RadioChatResponsePayload,
  UploadedFileMeta,
  UploadSessionStatus,
} from '../../shared/types';
import { auth } from './firebase';
import { getLocalAuthSession, type LocalAuthSession } from './localAuthSession';

const DEFAULT_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB chunks for large file support
const API_BASE = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '');

function apiUrl(path: string): string {
  return `${API_BASE}${path.startsWith('/') ? path : `/${path}`}`;
}

export interface ApiErrorShape extends Error {
  statusCode?: number;
  code?: string;
  requestId?: string;
  endpoint?: string;
}

export async function getAuthHeaders(): Promise<Record<string, string>> {
  const user = auth.currentUser;
  if (user) {
    const token = await user.getIdToken();
    return { Authorization: `Bearer ${token}` };
  }
  const local = getLocalAuthSession();
  if (local?.token) {
    return { Authorization: `Bearer ${local.token}` };
  }
  return {};
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit & { timeoutMs?: number } = {}
): Promise<Response> {
  const { timeoutMs = 30000, signal: externalSignal, ...rest } = init;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(new Error(`Request timed out after ${timeoutMs}ms`)), timeoutMs);

  const onExternalAbort = () => controller.abort(externalSignal?.reason);
  if (externalSignal) {
    if (externalSignal.aborted) {
      clearTimeout(timer);
      controller.abort(externalSignal.reason);
    } else {
      externalSignal.addEventListener('abort', onExternalAbort, { once: true });
    }
  }

  try {
    return await fetch(url, { ...rest, signal: controller.signal });
  } finally {
    clearTimeout(timer);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Validates HTTP response status and guarantees JSON parsing (explicitly detects HTML fallback bugs).
 */
async function parseJsonApiResponse<T>(res: Response, endpoint: string): Promise<T> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  const requestId = res.headers.get('x-request-id') || undefined;
  const rawText = await res.text();

  if (!contentType.includes('application/json')) {
    const looksHtml = rawText.trim().startsWith('<!doctype') || rawText.trim().startsWith('<html');
    throw Object.assign(
      new Error(
        looksHtml
          ? `Received an HTML page instead of JSON from ${endpoint}. Verify that Express /api routes are mounted before the SPA fallback.`
          : `Unexpected non-JSON response (${contentType || 'unknown'}) from ${endpoint}.`
      ),
      {
        statusCode: res.status,
        code: looksHtml ? 'HTML_FALLBACK_DETECTED' : 'NON_JSON_RESPONSE',
        requestId,
        endpoint,
      }
    );
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    throw Object.assign(new Error(`Malformed JSON payload returned from ${endpoint}.`), {
      statusCode: res.status,
      code: 'MALFORMED_JSON',
      requestId,
      endpoint,
    });
  }

  if (!res.ok || parsed.ok === false) {
    const errObj = parsed.error as { message?: string; code?: string } | undefined;
    const message = errObj?.message || `API request to ${endpoint} failed with HTTP ${res.status}.`;
    throw Object.assign(new Error(message), {
      statusCode: res.status,
      code: errObj?.code || 'API_ERROR',
      requestId: (parsed.requestId as string) || requestId,
      endpoint,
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
    modelResolution?: ModelResolutionStatus;
    analysisVersion: string;
    firebaseConfigured: boolean;
    firebaseProjectId: string | null;
    tempStorageWritable: boolean;
    uploadChunkBytes: number;
    maxUploadChunks?: number;
    maxFileBytes: number;
    pdfBatchPages: number;
    acceptedMimeTypes: string[];
    storageArchitecture?: string;
  };
}

export async function fetchApiHealth(): Promise<HealthApiResponse> {
  const endpoint = '/api/health';
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const res = await fetchWithTimeout(apiUrl(endpoint), { method: 'GET', timeoutMs: 12000 });
      return await parseJsonApiResponse<HealthApiResponse>(res, endpoint);
    } catch (err) {
      lastErr = err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 400));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Unable to reach /api/health');
}

export async function fetchUploadSessionStatus(uploadId: string): Promise<UploadSessionStatus> {
  const authHeaders = await getAuthHeaders();
  const endpoint = `/api/uploads/${encodeURIComponent(uploadId)}`;
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'GET',
    headers: authHeaders,
    timeoutMs: 12000,
  });
  const data = await parseJsonApiResponse<{ upload: UploadSessionStatus }>(res, endpoint);
  return data.upload;
}

/**
 * Chunked resumable file upload supporting large PDFs (>10 MB, up to 150 MB+) and multi-page images
 * with live progress, per-chunk retry, AbortSignal cancellation, and interrupted-upload recovery!
 */
export async function uploadFileInChunks(params: {
  file: File;
  role: DocumentRole;
  existingUploadId?: string;
  signal?: AbortSignal;
  onSessionInitialized?: (uploadId: string) => void;
  onProgress?: (percent: number, uploadedBytes: number, totalBytes: number) => void;
}): Promise<UploadedFileMeta> {
  const { file, role, existingUploadId, signal, onSessionInitialized, onProgress } = params;
  const authHeaders = await getAuthHeaders();
  if (!authHeaders.Authorization) {
    throw new Error('Please sign in before uploading examination papers.');
  }

  let uploadId = existingUploadId || '';
  let serverChunkSize = DEFAULT_CHUNK_BYTES;
  let totalChunks = Math.max(1, Math.ceil(file.size / serverChunkSize));
  const alreadyReceived = new Set<number>();

  // Check if an interrupted upload session can be resumed cleanly
  if (uploadId) {
    try {
      const existingStatus = await fetchUploadSessionStatus(uploadId);
      if (existingStatus.status === 'ready') {
        const completeHeaders = await getAuthHeaders();
        const completeRes = await fetchWithTimeout(
          apiUrl(`/api/uploads/${encodeURIComponent(uploadId)}/complete`),
          { method: 'POST', headers: completeHeaders, signal, timeoutMs: 30000 }
        );
        const completeData = await parseJsonApiResponse<{ file: UploadedFileMeta }>(
          completeRes,
          `/api/uploads/${uploadId}/complete`
        );
        onProgress?.(100, file.size, file.size);
        return completeData.file;
      }
      if (
        existingStatus.status === 'uploading' &&
        existingStatus.totalSizeBytes === file.size
      ) {
        serverChunkSize = existingStatus.chunkSizeBytes || DEFAULT_CHUNK_BYTES;
        totalChunks = existingStatus.totalChunks;
        existingStatus.receivedChunks.forEach((idx) => alreadyReceived.add(idx));
      } else {
        uploadId = '';
      }
    } catch {
      uploadId = '';
    }
  }

  // 1. Initialize upload session if not resuming an existing open session
  if (!uploadId) {
    totalChunks = Math.max(1, Math.ceil(file.size / DEFAULT_CHUNK_BYTES));
    const initRes = await fetchWithTimeout(apiUrl('/api/uploads/init'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        role,
        fileName: file.name,
        mimeType:
          file.type || (file.name.toLowerCase().endsWith('.pdf') ? 'application/pdf' : 'image/jpeg'),
        totalSizeBytes: file.size,
        totalChunks,
      }),
      signal,
      timeoutMs: 20000,
    });

    const initData = await parseJsonApiResponse<{
      upload: { uploadId: string; chunkSizeBytes: number; totalChunks: number };
    }>(initRes, '/api/uploads/init');
    uploadId = initData.upload.uploadId;
    serverChunkSize = initData.upload.chunkSizeBytes || DEFAULT_CHUNK_BYTES;
    totalChunks = initData.upload.totalChunks || totalChunks;
  }

  onSessionInitialized?.(uploadId);

  // 2. Stream missing binary chunks sequentially with per-chunk retry
  let uploadedBytes = 0;
  try {
    for (let index = 0; index < totalChunks; index += 1) {
      if (signal?.aborted) {
        await deleteUploadedFile(uploadId).catch(() => {});
        throw Object.assign(new Error('Upload cancelled by student.'), { code: 'UPLOAD_CANCELLED' });
      }
      const start = index * serverChunkSize;
      const end = Math.min(file.size, start + serverChunkSize);

      if (alreadyReceived.has(index)) {
        uploadedBytes = end;
        const pct = Math.min(99, Math.round((uploadedBytes / Math.max(1, file.size)) * 100));
        onProgress?.(pct, uploadedBytes, file.size);
        continue;
      }

      const blobSlice = file.slice(start, end);

      let chunkUploaded = false;
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 3; attempt += 1) {
        try {
          const freshHeaders = await getAuthHeaders();
          const chunkRes = await fetchWithTimeout(
            apiUrl(`/api/uploads/${encodeURIComponent(uploadId)}/chunk?index=${index}`),
            {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/octet-stream',
                ...freshHeaders,
              },
              body: blobSlice,
              signal,
              timeoutMs: 45000,
            }
          );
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
        if (signal?.aborted) {
          await deleteUploadedFile(uploadId).catch(() => {});
          throw Object.assign(new Error('Upload cancelled by student.'), { code: 'UPLOAD_CANCELLED' });
        }
        // Keep session intact on server so student can click Resume Upload!
        throw Object.assign(
          lastErr instanceof Error ? lastErr : new Error('Network interrupted during chunk upload.'),
          { uploadId, resumable: true }
        );
      }

      uploadedBytes = end;
      const pct = Math.min(99, Math.round((uploadedBytes / Math.max(1, file.size)) * 100));
      onProgress?.(pct, uploadedBytes, file.size);
    }

    // 3. Finalize upload (magic-byte check + PDF page count + SHA-256 stream)
    const freshHeaders = await getAuthHeaders();
    const completeRes = await fetchWithTimeout(
      apiUrl(`/api/uploads/${encodeURIComponent(uploadId)}/complete`),
      {
        method: 'POST',
        headers: freshHeaders,
        signal,
        timeoutMs: 45000,
      }
    );
    const completeData = await parseJsonApiResponse<{ file: UploadedFileMeta }>(
      completeRes,
      `/api/uploads/${uploadId}/complete`
    );
    onProgress?.(100, file.size, file.size);
    return completeData.file;
  } catch (err) {
    const isResumable = Boolean((err as { resumable?: boolean })?.resumable);
    if (!isResumable) {
      await deleteUploadedFile(uploadId).catch(() => {});
    }
    throw err;
  }
}

export async function deleteUploadedFile(uploadId: string): Promise<void> {
  const authHeaders = await getAuthHeaders();
  if (!authHeaders.Authorization) return;
  await fetchWithTimeout(apiUrl(`/api/uploads/${encodeURIComponent(uploadId)}`), {
    method: 'DELETE',
    headers: authHeaders,
    timeoutMs: 10000,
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
  const res = await fetchWithTimeout(apiUrl('/api/analysis/jobs'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...authHeaders,
    },
    body: JSON.stringify(params),
    timeoutMs: 30000,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, '/api/analysis/jobs');
  return data.job;
}

export async function fetchAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const endpoint = `/api/analysis/jobs/${encodeURIComponent(jobId)}`;
  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const authHeaders = await getAuthHeaders();
      const res = await fetchWithTimeout(apiUrl(endpoint), {
        method: 'GET',
        headers: authHeaders,
        timeoutMs: 15000,
      });
      const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, endpoint);
      return data.job;
    } catch (err) {
      lastErr = err;
      const status = (err as ApiErrorShape)?.statusCode;
      if (status === 401 || status === 403 || status === 404) throw err;
      if (attempt === 0) await new Promise((r) => setTimeout(r, 500));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('Failed to fetch analysis job status.');
}

export async function listUserAnalysisJobs(): Promise<AnalysisJobResponse[]> {
  const authHeaders = await getAuthHeaders();
  const endpoint = '/api/analysis/jobs';
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'GET',
    headers: authHeaders,
    timeoutMs: 15000,
  });
  const data = await parseJsonApiResponse<{ jobs: AnalysisJobResponse[] }>(res, endpoint);
  return data.jobs;
}

export async function retryAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const endpoint = `/api/analysis/jobs/${encodeURIComponent(jobId)}/retry`;
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'POST',
    headers: authHeaders,
    timeoutMs: 20000,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, endpoint);
  return data.job;
}

export async function cancelAnalysisJob(jobId: string): Promise<AnalysisJobResponse> {
  const authHeaders = await getAuthHeaders();
  const endpoint = `/api/analysis/jobs/${encodeURIComponent(jobId)}/cancel`;
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'POST',
    headers: authHeaders,
    timeoutMs: 15000,
  });
  const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, endpoint);
  return data.job;
}

export async function reportJobPersistence(params: {
  jobId: string;
  persisted: boolean;
  errorMessage?: string;
}): Promise<AnalysisJobResponse | null> {
  try {
    const authHeaders = await getAuthHeaders();
    const endpoint = `/api/analysis/jobs/${encodeURIComponent(params.jobId)}/persistence`;
    const res = await fetchWithTimeout(apiUrl(endpoint), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...authHeaders,
      },
      body: JSON.stringify({
        persisted: params.persisted,
        errorMessage: params.errorMessage,
      }),
      timeoutMs: 12000,
    });
    const data = await parseJsonApiResponse<{ job: AnalysisJobResponse }>(res, endpoint);
    return data.job;
  } catch {
    return null;
  }
}

export async function runServerDiagnostics(probeGemini: boolean): Promise<DiagnosticSuiteReport> {
  const authHeaders = await getAuthHeaders();
  const endpoint = `/api/diagnostics/run?probeGemini=${probeGemini ? '1' : '0'}`;
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'GET',
    headers: authHeaders,
    timeoutMs: 45000,
  });
  const data = await parseJsonApiResponse<{ report: DiagnosticSuiteReport }>(res, endpoint);
  return data.report;
}

/**
 * Live diagnostic probes verifying that missing /api/* routes return JSON 404 (never HTML)
 * and unauthenticated protected /api/* routes return JSON 401.
 */
export async function probeApiRoutingContracts(): Promise<{
  missing404: { ok: boolean; status: number; isJson: boolean; detail: string };
  unauth401: { ok: boolean; status: number; isJson: boolean; detail: string };
}> {
  const res404 = await fetchWithTimeout(apiUrl('/api/__diagnostic_nonexistent_route__'), {
    method: 'GET',
    timeoutMs: 10000,
  });
  const ct404 = (res404.headers.get('content-type') || '').toLowerCase();
  const isJson404 = ct404.includes('application/json');
  const body404 = isJson404 ? await res404.json().catch(() => null) : null;

  const res401 = await fetchWithTimeout(apiUrl('/api/analysis/jobs'), {
    method: 'GET',
    // Explicitly omit Authorization header to verify 401 gate
    headers: {},
    timeoutMs: 10000,
  });
  const ct401 = (res401.headers.get('content-type') || '').toLowerCase();
  const isJson401 = ct401.includes('application/json');
  const body401 = isJson401 ? await res401.json().catch(() => null) : null;

  return {
    missing404: {
      ok: res404.status === 404 && isJson404 && body404?.ok === false,
      status: res404.status,
      isJson: isJson404,
      detail:
        res404.status === 404 && isJson404
          ? `Returned HTTP 404 with structured JSON (${body404?.error?.code || 'API_ROUTE_NOT_FOUND'}).`
          : `Expected HTTP 404 JSON, got HTTP ${res404.status} (${ct404 || 'no content-type'}).`,
    },
    unauth401: {
      ok: res401.status === 401 && isJson401 && body401?.ok === false,
      status: res401.status,
      isJson: isJson401,
      detail:
        res401.status === 401 && isJson401
          ? `Returned HTTP 401 with structured JSON (${body401?.error?.code || 'AUTH_REQUIRED'}).`
          : `Expected HTTP 401 JSON, got HTTP ${res401.status} (${ct401 || 'no content-type'}).`,
    },
  };
}

/**
 * Streams a live response from Engineer's Radio (POST /api/radio/chat?stream=1)
 * with AbortSignal stop-generation support and automatic fallback to JSON mode.
 */
export async function streamEngineersRadioChat(params: {
  payload: RadioChatRequestPayload;
  signal?: AbortSignal;
  onMeta?: (meta: {
    modelId: string;
    suggestedFollowUps: string[];
    contextSummary: {
      hasActiveReport: boolean;
      activeExamName: string | null;
      historicalAttemptsCount: number;
    };
  }) => void;
  onDelta: (delta: string) => void;
}): Promise<{
  fullText: string;
  modelId: string;
  suggestedFollowUps: string[];
}> {
  const authHeaders = await getAuthHeaders();
  if (!authHeaders.Authorization) {
    throw new Error('Sign in with your verified Pit Wall account to talk to Engineer’s Radio.');
  }

  const endpoint = '/api/radio/chat?stream=1';
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'text/event-stream',
      ...authHeaders,
    },
    body: JSON.stringify(params.payload),
    signal: params.signal,
    timeoutMs: 90000,
  });

  const contentType = (res.headers.get('content-type') || '').toLowerCase();

  // If error or non-SSE JSON response returned, parse cleanly as JSON
  if (!res.ok || contentType.includes('application/json')) {
    const parsed = await parseJsonApiResponse<RadioChatResponsePayload>(res, '/api/radio/chat');
    params.onMeta?.({
      modelId: parsed.modelId,
      suggestedFollowUps: parsed.suggestedFollowUps,
      contextSummary: parsed.contextSummary,
    });
    params.onDelta(parsed.reply);
    return {
      fullText: parsed.reply,
      modelId: parsed.modelId,
      suggestedFollowUps: parsed.suggestedFollowUps,
    };
  }

  if (!contentType.includes('text/event-stream') || !res.body) {
    throw new Error(`Unexpected response stream format (${contentType || 'unknown'}) from Engineer’s Radio.`);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let fullText = '';
  let modelId = 'gemini-4-hydrogen';
  let suggestedFollowUps: string[] = [];

  const handleAbort = () => {
    void reader.cancel().catch(() => {});
  };
  if (params.signal) {
    if (params.signal.aborted) {
      handleAbort();
      throw new DOMException('Aborted', 'AbortError');
    }
    params.signal.addEventListener('abort', handleAbort, { once: true });
  }

  try {
    while (true) {
      if (params.signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }
      const { value, done } = await reader.read();
      if (done || params.signal?.aborted) break;
      buffer += decoder.decode(value, { stream: true });

      const frames = buffer.split('\n\n');
      buffer = frames.pop() ?? '';

      for (const frame of frames) {
        const lines = frame.split('\n');
        let eventName = 'message';
        let dataLine = '';
        for (const l of lines) {
          if (l.startsWith('event:')) {
            eventName = l.slice('event:'.length).trim();
          } else if (l.startsWith('data:')) {
            dataLine += l.slice('data:'.length).trim();
          }
        }
        if (!dataLine) continue;

        const dataObj = JSON.parse(dataLine) as Record<string, unknown>;
        if (eventName === 'meta') {
          modelId = (dataObj.modelId as string) || modelId;
          suggestedFollowUps = Array.isArray(dataObj.suggestedFollowUps)
            ? (dataObj.suggestedFollowUps as string[])
            : [];
          params.onMeta?.({
            modelId,
            suggestedFollowUps,
            contextSummary: (dataObj.contextSummary as {
              hasActiveReport: boolean;
              activeExamName: string | null;
              historicalAttemptsCount: number;
            }) || { hasActiveReport: false, activeExamName: null, historicalAttemptsCount: 0 },
          });
        } else if (eventName === 'delta') {
          const textPiece = (dataObj.text as string) || '';
          if (textPiece) {
            fullText += textPiece;
            params.onDelta(textPiece);
          }
        } else if (eventName === 'error') {
          throw Object.assign(
            new Error((dataObj.message as string) || 'Engineer’s Radio encountered an error.'),
            { code: (dataObj.code as string) || 'RADIO_STREAM_ERROR' }
          );
        }
      }
    }
  } finally {
    params.signal?.removeEventListener('abort', handleAbort);
    reader.releaseLock();
  }

  return { fullText, modelId, suggestedFollowUps };
}

export async function localAuthRegister(params: {
  name: string;
  email: string;
  password: string;
}): Promise<LocalAuthSession> {
  const endpoint = '/api/local-auth/register';
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 15000,
  });
  const data = await parseJsonApiResponse<{ token: string; user: LocalAuthSession['user'] }>(res, endpoint);
  return { token: data.token, user: data.user };
}

export async function localAuthLogin(params: {
  email: string;
  password: string;
}): Promise<LocalAuthSession> {
  const endpoint = '/api/local-auth/login';
  const res = await fetchWithTimeout(apiUrl(endpoint), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
    timeoutMs: 15000,
  });
  const data = await parseJsonApiResponse<{ token: string; user: LocalAuthSession['user'] }>(res, endpoint);
  return { token: data.token, user: data.user };
}

export async function localAuthVerifySession(token: string): Promise<boolean> {
  try {
    const res = await fetchWithTimeout(apiUrl('/api/local-auth/me'), {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` },
      timeoutMs: 8000,
    });
    return res.ok;
  } catch {
    return false;
  }
}
