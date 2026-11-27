import crypto from 'node:crypto';

export interface StructuredLogFields {
  requestId?: string;
  jobId?: string;
  operation: string;
  modelId?: string;
  durationMs?: number;
  errorCode?: string;
  statusCode?: number;
  detail?: string;
  [key: string]: unknown;
}

const REDACTED_KEYS = new Set([
  'authorization',
  'token',
  'idtoken',
  'apikey',
  'gemini_api_key',
  'password',
  'secret',
  'studentanswer',
  'rawbytes',
  'base64',
]);

function sanitizeFields(fields: StructuredLogFields): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(fields)) {
    if (REDACTED_KEYS.has(k.toLowerCase())) {
      out[k] = '[REDACTED]';
      continue;
    }
    if (typeof v === 'string' && v.length > 300) {
      out[k] = `${v.slice(0, 297)}...`;
    } else {
      out[k] = v;
    }
  }
  return out;
}

export function createRequestId(): string {
  return `req_${crypto.randomBytes(6).toString('hex')}`;
}

export function logInfo(fields: StructuredLogFields): void {
  console.log(
    JSON.stringify({
      level: 'INFO',
      timestamp: new Date().toISOString(),
      ...sanitizeFields(fields),
    })
  );
}

export function logWarn(fields: StructuredLogFields): void {
  console.warn(
    JSON.stringify({
      level: 'WARN',
      timestamp: new Date().toISOString(),
      ...sanitizeFields(fields),
    })
  );
}

export function logError(fields: StructuredLogFields): void {
  console.error(
    JSON.stringify({
      level: 'ERROR',
      timestamp: new Date().toISOString(),
      ...sanitizeFields(fields),
    })
  );
}
