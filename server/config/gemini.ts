import { GoogleGenAI } from '@google/genai';

/**
 * Centralised server-side Gemini & document processing configuration.
 * Keep runtime model selection isolated here so no route or UI hardcodes models.
 */
export const PITWALL_CONFIG = {
  /** Free-tier eligible multimodal Gemini 4 model (configurable via GEMINI_MODEL env var) */
  geminiModel: process.env.GEMINI_MODEL?.trim() || 'gemini-4-hydrogen',
  analysisVersion: 'pitwall-v1.0.0',
  /** Number of PDF pages processed per multimodal Gemini batch to avoid truncation or token overflow */
  pdfBatchPages: Number(process.env.PITWALL_PDF_BATCH_PAGES) || 8,
  /** Number of separate image pages grouped per multimodal Gemini batch */
  imageBatchCount: Number(process.env.PITWALL_IMAGE_BATCH_COUNT) || 6,
  /** Chunk size for resumable binary uploads (2 MB chunks keep every request well below Cloud Run 32 MB ceiling) */
  uploadChunkBytes: 2 * 1024 * 1024,
  /** Platform-bounded transient file ceiling (100 MB per document, not an arbitrary 10 MB cap) */
  maxFileBytes: 100 * 1024 * 1024,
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
  /** Ephemeral temp directory on Cloud Run / container */
  tempRootDir: '/tmp/pitwall-runtime',
} as const;

let cachedAiClient: GoogleGenAI | null = null;

export function isGeminiConfigured(): boolean {
  const key = process.env.GEMINI_API_KEY?.trim();
  return Boolean(key && key !== 'MY_GEMINI_API_KEY');
}

export function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets.'
    );
  }
  if (!cachedAiClient) {
    cachedAiClient = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAiClient;
}
