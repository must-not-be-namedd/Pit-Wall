import os from 'node:os';
import path from 'node:path';
import { GoogleGenAI } from '@google/genai';
import type { ModelResolutionStatus } from '../../shared/types';
import { logInfo, logWarn } from '../utils/logger';

/**
 * Ranked current multimodal Gemini models suitable for Pit Wall PDF/image answer-sheet
 * evaluation, structured JSON extraction, and Engineer's Radio academic tutoring.
 * Ordered for optimal Starter Tier reliability, 1M context window, multimodal fidelity, and quota safety.
 */
export const CANDIDATE_GEMINI_MODELS = [
  'gemini-4-hydrogen',
  'gemini-4-argon',
  'gemini-4-neon',
  'gemini-4-carbon',
  'gemini-3.5-flash-lite',
] as const;

const DEPRECATED_MODEL_PREFIXES = ['gemini-1.5', 'gemini-2.0', 'gemini-2.5', 'gemini-1.0', 'gemini-pro'];

const PLACEHOLDER_MODEL_VALUES = new Set([
  '',
  'my_gemini_model',
  'secret value',
  'your_gemini_model',
  'auto',
  'automatic',
  'default',
  'undefined',
  'null',
]);

function looksLikeSecretOrInvalidModelId(raw: string): { invalid: boolean; reason: string | null } {
  const trimmed = raw.trim();
  if (!trimmed || PLACEHOLDER_MODEL_VALUES.has(trimmed.toLowerCase())) {
    return { invalid: true, reason: null };
  }
  // Protect against accidental API key pasted into GEMINI_MODEL prompt
  if (trimmed.startsWith('AIza') || (trimmed.length >= 32 && !/^(models\/)?(gemini|gemma)-/i.test(trimmed))) {
    return {
      invalid: true,
      reason:
        'GEMINI_MODEL contained a credential-shaped or unrecognized string rather than a model identifier; ignored safely and auto-selected gemini-4-hydrogen.',
    };
  }
  const normalized = trimmed.replace(/^models\//i, '').toLowerCase();
  if (DEPRECATED_MODEL_PREFIXES.some((prefix) => normalized.startsWith(prefix))) {
    return {
      invalid: true,
      reason: `Deprecated model "${normalized}" was requested via GEMINI_MODEL; automatically upgraded to current multimodal model gemini-4-hydrogen.`,
    };
  }
  if (!/^[a-zA-Z0-9._/-]{3,80}$/.test(trimmed)) {
    return {
      invalid: true,
      reason: 'GEMINI_MODEL had invalid characters; automatically defaulted to gemini-4-hydrogen.',
    };
  }
  return { invalid: false, reason: null };
}

interface InternalModelState {
  selectedModel: string;
  source: ModelResolutionStatus['source'];
  verifiedAccessible: boolean;
  note: string | null;
  checkedAt: string | null;
  unavailableModels: Set<string>;
}

function createInitialModelState(): InternalModelState {
  const rawEnv = process.env.GEMINI_MODEL?.trim() ?? '';
  const check = looksLikeSecretOrInvalidModelId(rawEnv);
  if (!rawEnv || check.invalid) {
    return {
      selectedModel: CANDIDATE_GEMINI_MODELS[0],
      source: 'default_auto',
      verifiedAccessible: false,
      note: check.reason,
      checkedAt: null,
      unavailableModels: new Set<string>(),
    };
  }
  const cleanId = rawEnv.replace(/^models\//i, '');
  return {
    selectedModel: cleanId,
    source: 'env_override',
    verifiedAccessible: false,
    note: `Using configured runtime model ${cleanId}.`,
    checkedAt: null,
    unavailableModels: new Set<string>(),
  };
}

let modelState: InternalModelState = createInitialModelState();
let lastDiscoveryMs = 0;
const MODEL_DISCOVERY_TTL_MS = 10 * 60 * 1000;

/**
 * Centralised server-side Gemini & document processing configuration.
 * Keep runtime model selection isolated here so no route or UI hardcodes models.
 */
export const PITWALL_CONFIG = {
  get geminiModel(): string {
    return modelState.selectedModel;
  },
  analysisVersion: 'pitwall-v2.1.0',
  /** Number of PDF pages processed per multimodal Gemini batch (16 pages leverages 1M context cleanly) */
  pdfBatchPages: Math.max(1, Math.min(24, Number(process.env.PITWALL_PDF_BATCH_PAGES) || 16)),
  /** Soft byte ceiling per PDF batch slice (14 MB) to keep network upload & vision encoding fast */
  maxBatchPayloadBytes: 14 * 1024 * 1024,
  /** Bounded parallel Gemini batch workers for multi-batch long documents (preserves page order on merge) */
  batchConcurrency: Math.max(1, Math.min(4, Number(process.env.PITWALL_BATCH_CONCURRENCY) || 3)),
  /** Number of separate image pages grouped per multimodal Gemini batch */
  imageBatchCount: Math.max(1, Math.min(12, Number(process.env.PITWALL_IMAGE_BATCH_COUNT) || 8)),
  /** Chunk size for resumable binary uploads (2 MB chunks keep every HTTP request well below Cloud Run 32 MB limit) */
  uploadChunkBytes: 2 * 1024 * 1024,
  /** Max chunks per upload session (250 * 2 MB = 500 MB protocol support) */
  maxUploadChunks: 250,
  /** Platform-bounded transient file ceiling (150 MB per document default; no arbitrary 10 MB cap) */
  maxFileBytes: Number(process.env.PITWALL_MAX_FILE_BYTES) || 150 * 1024 * 1024,
  /** Bounded transient retries for Gemini 5xx / network errors */
  maxGeminiRetries: 2,
  /** Allowed upload MIME types */
  allowedMimeTypes: new Set([
    'application/pdf',
    'image/jpeg',
    'image/jpg',
    'image/png',
    'image/webp',
  ]),
  /** Cross-platform ephemeral temp directory (/tmp/pitwall-runtime on Cloud Run/Linux, %TEMP%/pitwall-runtime on Windows) */
  tempRootDir: process.env.PITWALL_TEMP_DIR?.trim() || path.join(os.tmpdir(), 'pitwall-runtime'),
};

let cachedAiClient: GoogleGenAI | null = null;
let cachedApiKeyFingerprint: string | null = null;

export function isGeminiConfigured(): boolean {
  const key = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY' && key !== 'YOUR_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = (process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY || '').trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY' || apiKey === 'YOUR_API_KEY') {
    throw Object.assign(
      new Error(
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets or .env.local.'
      ),
      { statusCode: 503, code: 'GEMINI_KEY_MISSING' }
    );
  }
  const fp = `${apiKey.length}:${apiKey.slice(0, 3)}`;
  if (!cachedAiClient || cachedApiKeyFingerprint !== fp) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
    cachedApiKeyFingerprint = fp;
  }
  return cachedAiClient;
}

export function getModelResolutionStatus(): ModelResolutionStatus {
  // Re-evaluate if GEMINI_MODEL changed dynamically in tests/runtime before discovery
  const rawEnv = process.env.GEMINI_MODEL?.trim() ?? '';
  if (rawEnv) {
    const check = looksLikeSecretOrInvalidModelId(rawEnv);
    const clean = rawEnv.replace(/^models\//i, '');
    if (!check.invalid && clean !== modelState.selectedModel && !modelState.unavailableModels.has(clean)) {
      modelState.selectedModel = clean;
      modelState.source = 'env_override';
      modelState.note = `Using configured runtime model ${clean}.`;
    } else if (check.invalid && check.reason && !modelState.note) {
      modelState.note = check.reason;
    }
  }

  return {
    selectedModel: modelState.selectedModel,
    source: modelState.source,
    fallbackChain: [...CANDIDATE_GEMINI_MODELS],
    verifiedAccessible: modelState.verifiedAccessible,
    note: modelState.note,
    checkedAt: modelState.checkedAt,
  };
}

/**
 * Inspects live accessible models on the configured Gemini API project (cached with TTL)
 * and selects the strongest compatible multimodal model automatically.
 */
export async function resolveRuntimeGeminiModel(options?: {
  forceRefresh?: boolean;
}): Promise<ModelResolutionStatus> {
  const status = getModelResolutionStatus();
  if (!isGeminiConfigured()) {
    return status;
  }

  const now = Date.now();
  if (!options?.forceRefresh && modelState.verifiedAccessible && now - lastDiscoveryMs < MODEL_DISCOVERY_TTL_MS) {
    return getModelResolutionStatus();
  }

  try {
    const ai = getGeminiClient();
    const availableNames = new Set<string>();
    const pager = await ai.models.list({ config: { pageSize: 100 } });
    for await (const m of pager) {
      if (m.name) {
        availableNames.add(m.name.replace(/^models\//i, ''));
      }
    }

    lastDiscoveryMs = now;
    modelState.checkedAt = new Date().toISOString();

    if (availableNames.size > 0) {
      const preferredOrder = [
        modelState.selectedModel,
        ...CANDIDATE_GEMINI_MODELS.filter((c) => c !== modelState.selectedModel),
      ].filter((m) => !modelState.unavailableModels.has(m));

      const matched = preferredOrder.find((candidate) => availableNames.has(candidate));
      if (matched) {
        const changed = matched !== modelState.selectedModel;
        modelState.selectedModel = matched;
        modelState.verifiedAccessible = true;
        modelState.source = changed ? 'fallback_recovery' : 'live_verified';
        modelState.note = changed
          ? `Selected accessible project model ${matched} after checking live API availability.`
          : `Verified ${matched} is accessible on the configured API project.`;
        logInfo({
          operation: 'gemini.model.resolved',
          modelId: matched,
          detail: modelState.note,
        });
      } else {
        // Keep top candidate if list used versioned aliases not matching exact base alias
        modelState.note =
          modelState.note ||
          `Model catalogue returned ${availableNames.size} entries; retaining ${modelState.selectedModel} with runtime fallback protection.`;
      }
    }
  } catch (err) {
    logWarn({
      operation: 'gemini.model.discovery_skipped',
      modelId: modelState.selectedModel,
      detail: err instanceof Error ? err.message : String(err),
    });
  }

  return getModelResolutionStatus();
}

/**
 * Marks a model ID as unavailable when a 404 / NOT_FOUND error occurs at runtime
 * and switches immediately to the next compatible fallback model.
 */
export function markModelUnavailableAndFallback(failedModel: string): string | null {
  const cleanFailed = failedModel.replace(/^models\//i, '');
  modelState.unavailableModels.add(cleanFailed);
  const next = CANDIDATE_GEMINI_MODELS.find((m) => !modelState.unavailableModels.has(m));
  if (!next) {
    return null;
  }
  modelState.selectedModel = next;
  modelState.source = 'fallback_recovery';
  modelState.verifiedAccessible = false;
  modelState.checkedAt = new Date().toISOString();
  modelState.note = `Model ${cleanFailed} was unavailable; automatically switched to fallback model ${next}.`;
  logWarn({
    operation: 'gemini.model.fallback',
    modelId: next,
    detail: modelState.note,
  });
  return next;
}
