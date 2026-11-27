import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { validateEmailAddress } from '../../shared/emailValidation';
import { ensureAttemptSummary } from '../../shared/reconciliation';
import type {
  DailyActivityRecord,
  HydratedExamAttempt,
  SavedExamAttempt,
  UserProfile,
  ValidatedExamReport,
} from '../../shared/types';

/**
 * Local development authentication & persistent JSON repository.
 * STRICTLY disabled on Cloud Run (when K_SERVICE is set) — production always uses
 * Firebase Authentication + Cloud Firestore with strict owner-only security rules.
 *
 * Used on localhost when the AI Studio Firebase project restricts Email/Password
 * or localhost OAuth domains so students/developers can still register, log in,
 * upload papers, run live Gemini evaluations, use Engineer's Radio, and persist reports.
 */

export function isLocalAuthEnabled(): boolean {
  // Never activate on Cloud Run or when explicitly disabled
  if (process.env.K_SERVICE) return false;
  if (process.env.PITWALL_DISABLE_LOCAL_AUTH === '1') return false;
  return true;
}

const DATA_DIR = path.resolve(process.cwd(), '.pitwall-local-data');
const ACCOUNTS_FILE = path.resolve(DATA_DIR, 'accounts.json');
const STORE_FILE = path.resolve(DATA_DIR, 'store.json');
const SECRET_FILE = path.resolve(DATA_DIR, 'session-secret.key');
const TOKEN_PREFIX = 'pwlocal.';

interface LocalAccountRecord {
  uid: string;
  email: string;
  displayName: string;
  saltHex: string;
  passwordHashHex: string;
  createdAt: string;
}

interface LocalStoreSchema {
  profiles: Record<string, UserProfile>;
  attempts: Record<string, Record<string, HydratedExamAttempt>>; // uid -> attemptId -> HydratedExamAttempt
  dailyActivity: Record<string, Record<string, DailyActivityRecord>>; // uid -> YYYY-MM-DD -> DailyActivityRecord
}

function ensureDataDir(): void {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

let cachedSecret: Buffer | null = null;
function getSigningSecret(): Buffer {
  if (cachedSecret) return cachedSecret;
  ensureDataDir();
  if (fs.existsSync(SECRET_FILE)) {
    const raw = fs.readFileSync(SECRET_FILE, 'utf8').trim();
    if (raw.length >= 32) {
      cachedSecret = Buffer.from(raw, 'hex');
      return cachedSecret;
    }
  }
  const fresh = crypto.randomBytes(32);
  fs.writeFileSync(SECRET_FILE, fresh.toString('hex'), { mode: 0o600 });
  cachedSecret = fresh;
  return cachedSecret;
}

function loadAccounts(): LocalAccountRecord[] {
  ensureDataDir();
  if (!fs.existsSync(ACCOUNTS_FILE)) return [];
  try {
    return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8')) as LocalAccountRecord[];
  } catch {
    return [];
  }
}

function saveAccounts(accounts: LocalAccountRecord[]): void {
  ensureDataDir();
  fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(accounts, null, 2));
}

function loadStore(): LocalStoreSchema {
  ensureDataDir();
  if (!fs.existsSync(STORE_FILE)) {
    return { profiles: {}, attempts: {}, dailyActivity: {} };
  }
  try {
    const parsed = JSON.parse(fs.readFileSync(STORE_FILE, 'utf8')) as Partial<LocalStoreSchema>;
    return {
      profiles: parsed.profiles ?? {},
      attempts: parsed.attempts ?? {},
      dailyActivity: parsed.dailyActivity ?? {},
    };
  } catch {
    return { profiles: {}, attempts: {}, dailyActivity: {} };
  }
}

function saveStore(store: LocalStoreSchema): void {
  ensureDataDir();
  fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2));
}

function hashPassword(password: string, saltHex: string): string {
  return crypto.scryptSync(password, saltHex, 64).toString('hex');
}

export interface LocalTokenPayload {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: true;
  iat: number;
  exp: number;
}

function signLocalToken(user: { uid: string; email: string; displayName: string }): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload: LocalTokenPayload = {
    uid: user.uid,
    email: user.email,
    displayName: user.displayName,
    emailVerified: true,
    iat: nowSec,
    exp: nowSec + 7 * 24 * 3600, // 7 days
  };
  const payloadB64 = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sigB64 = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest('base64url');
  return `${TOKEN_PREFIX}${payloadB64}.${sigB64}`;
}

export function isLocalTokenFormat(token: string): boolean {
  return token.startsWith(TOKEN_PREFIX);
}

export function verifyLocalToken(token: string): LocalTokenPayload {
  if (!isLocalAuthEnabled()) {
    throw Object.assign(new Error('Local auth tokens are disabled in this environment.'), {
      statusCode: 401,
      code: 'AUTH_INVALID_TOKEN',
    });
  }
  if (!token.startsWith(TOKEN_PREFIX)) {
    throw Object.assign(new Error('Invalid local token prefix.'), {
      statusCode: 401,
      code: 'AUTH_INVALID_TOKEN',
    });
  }
  const rest = token.slice(TOKEN_PREFIX.length);
  const parts = rest.split('.');
  if (parts.length !== 2) {
    throw Object.assign(new Error('Malformed local session token.'), {
      statusCode: 401,
      code: 'AUTH_INVALID_TOKEN',
    });
  }
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadB64)
    .digest();
  const actualSig = Buffer.from(sigB64, 'base64url');
  if (actualSig.length !== expectedSig.length || !crypto.timingSafeEqual(actualSig, expectedSig)) {
    throw Object.assign(new Error('Invalid session signature. Please sign in again.'), {
      statusCode: 401,
      code: 'AUTH_INVALID_TOKEN',
    });
  }
  const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as LocalTokenPayload;
  if (!parsed.uid || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
    throw Object.assign(new Error('Session expired. Please sign in again.'), {
      statusCode: 401,
      code: 'AUTH_EXPIRED_TOKEN',
    });
  }
  return parsed;
}

export function registerLocalAccount(params: {
  name: string;
  email: string;
  password: string;
}): { token: string; user: { uid: string; email: string; displayName: string; emailVerified: true } } {
  const emailCheck = validateEmailAddress(params.email);
  if (!emailCheck.valid) {
    throw Object.assign(new Error(emailCheck.error || 'Enter a valid email address.'), {
      statusCode: 400,
      code: 'INVALID_EMAIL',
    });
  }
  const email = emailCheck.normalized;
  const displayName = params.name.trim() || email.split('@')[0] || 'Student';
  if (params.password.length < 6) {
    throw Object.assign(new Error('Password must be at least 6 characters.'), {
      statusCode: 400,
      code: 'WEAK_PASSWORD',
    });
  }

  const accounts = loadAccounts();
  if (accounts.some((a) => a.email === email)) {
    throw Object.assign(new Error('An account already exists with this email. Switch to Log In instead.'), {
      statusCode: 409,
      code: 'EMAIL_ALREADY_IN_USE',
    });
  }

  const uid = `loc_${crypto.randomBytes(10).toString('hex')}`;
  const saltHex = crypto.randomBytes(16).toString('hex');
  const passwordHashHex = hashPassword(params.password, saltHex);

  const record: LocalAccountRecord = {
    uid,
    email,
    displayName,
    saltHex,
    passwordHashHex,
    createdAt: new Date().toISOString(),
  };
  accounts.push(record);
  saveAccounts(accounts);

  const user = { uid, email, displayName, emailVerified: true as const };
  return { token: signLocalToken(user), user };
}

export function loginLocalAccount(params: {
  email: string;
  password: string;
}): { token: string; user: { uid: string; email: string; displayName: string; emailVerified: true } } {
  const emailCheck = validateEmailAddress(params.email);
  const email = emailCheck.normalized;
  const accounts = loadAccounts();
  const existing = accounts.find((a) => a.email === email);
  if (!existing && !emailCheck.valid) {
    throw Object.assign(new Error(emailCheck.error || 'Enter a valid email address.'), {
      statusCode: 400,
      code: 'INVALID_EMAIL',
    });
  }
  if (!existing) {
    throw Object.assign(
      new Error('No local account found for this email yet. Switch to Sign Up to create it in one step.'),
      { statusCode: 401, code: 'USER_NOT_FOUND' }
    );
  }
  const candidateHash = Buffer.from(hashPassword(params.password, existing.saltHex), 'hex');
  const storedHash = Buffer.from(existing.passwordHashHex, 'hex');
  if (candidateHash.length !== storedHash.length || !crypto.timingSafeEqual(candidateHash, storedHash)) {
    throw Object.assign(new Error('Incorrect password. Please check your password and try again.'), {
      statusCode: 401,
      code: 'INVALID_CREDENTIAL',
    });
  }

  const user = {
    uid: existing.uid,
    email: existing.email,
    displayName: existing.displayName,
    emailVerified: true as const,
  };
  return { token: signLocalToken(user), user };
}

// -----------------------------------------------------------------------------
// Owner-Isolated Local Persistence (Profiles, Exam Attempts, Daily Activity)
// -----------------------------------------------------------------------------
export function localGetProfile(uid: string): UserProfile | null {
  const store = loadStore();
  return store.profiles[uid] ?? null;
}

export function localSaveProfile(
  uid: string,
  profileData: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>
): UserProfile {
  const store = loadStore();
  const prev = store.profiles[uid];
  const now = new Date().toISOString();
  const saved: UserProfile = {
    ...profileData,
    uid,
    createdAt: prev?.createdAt ?? now,
    updatedAt: now,
  };
  store.profiles[uid] = saved;
  saveStore(store);
  return saved;
}

function getLocalDateKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function localRecordActivity(
  uid: string,
  activityType: 'paper_analysis' | 'manual_entry' | 'strategy_completed'
): void {
  const store = loadStore();
  const dateKey = getLocalDateKey();
  store.dailyActivity[uid] = store.dailyActivity[uid] ?? {};
  const existing = store.dailyActivity[uid][dateKey];
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (!existing) {
    store.dailyActivity[uid][dateKey] = {
      activityDate: dateKey,
      ownerUid: uid,
      analysisCount: activityType === 'strategy_completed' ? 0 : 1,
      strategiesCompletedCount: activityType === 'strategy_completed' ? 1 : 0,
      activityTypes: [activityType],
      timezone: tz,
      updatedAt: new Date().toISOString(),
    };
  } else {
    if (!existing.activityTypes.includes(activityType)) {
      existing.activityTypes.push(activityType);
    }
    if (activityType === 'strategy_completed') {
      existing.strategiesCompletedCount += 1;
    } else {
      existing.analysisCount += 1;
    }
    existing.updatedAt = new Date().toISOString();
  }
  saveStore(store);
}

export function localSaveValidatedReport(uid: string, report: ValidatedExamReport): SavedExamAttempt {
  const store = loadStore();
  store.attempts[uid] = store.attempts[uid] ?? {};

  // Idempotency guard
  for (const existing of Object.values(store.attempts[uid])) {
    if (existing.idempotencyKey === report.idempotencyKey && existing.analysisStatus === 'completed') {
      return toSavedSummary(existing);
    }
  }

  const now = new Date().toISOString();
  const summary = ensureAttemptSummary({
    attemptId: report.attemptId,
    examName: report.examMetadata.examName,
    classLevel: report.examMetadata.classLevel,
    subject: report.examMetadata.subject,
    examType: report.examMetadata.examType,
    examDate: report.examMetadata.examDate,
    maximumMarks: report.examMetadata.maximumMarks,
    marksObtained: report.attemptSummary.marksObtained,
    marksLost: report.attemptSummary.marksLost,
    percentage: report.attemptSummary.percentage,
    marksSource: report.attemptSummary.marksSource,
    attemptSummary: report.attemptSummary,
  });

  const hydrated: HydratedExamAttempt = {
    attemptId: report.attemptId,
    ownerUid: uid,
    idempotencyKey: report.idempotencyKey,
    examName: report.examMetadata.examName,
    classLevel: report.examMetadata.classLevel,
    subject: report.examMetadata.subject,
    examType: report.examMetadata.examType,
    examDate: report.examMetadata.examDate,
    durationMinutes: report.examMetadata.durationMinutes ?? null,
    maximumMarks: summary.maximumMarks,
    marksObtained: summary.marksObtained,
    marksLost: summary.marksLost,
    percentage: summary.percentage,
    marksSource: summary.marksSource,
    inputMode: report.inputMode,
    analysisStatus: 'completed',
    analysisVersion: report.analysisVersion,
    modelId: report.modelId ?? null,
    keyInsight: summary.keyInsight,
    overallBand: summary.overallBand,
    attemptSummary: summary,
    radioDebrief: report.radioDebrief ?? null,
    limitations: report.limitations ?? [],
    fileMetadata: report.fileMetadata ?? [],
    counts: report.counts,
    createdAt: now,
    updatedAt: now,
    sections: report.sections ?? [],
    questions: report.questions ?? [],
    mistakes: report.mistakes ?? [],
    strategies: report.strategies ?? [],
  };

  store.attempts[uid][report.attemptId] = hydrated;
  saveStore(store);
  localRecordActivity(uid, report.inputMode === 'manual' ? 'manual_entry' : 'paper_analysis');
  return toSavedSummary(hydrated);
}

function toSavedSummary(att: HydratedExamAttempt): SavedExamAttempt {
  const { sections: _s, questions: _q, mistakes: _m, strategies: _st, ...rest } = att;
  return {
    ...rest,
    attemptSummary: ensureAttemptSummary(rest),
  };
}

export function localListAttempts(uid: string): SavedExamAttempt[] {
  const store = loadStore();
  const map = store.attempts[uid] ?? {};
  return Object.values(map)
    .map(toSavedSummary)
    .sort((a, b) => (b.examDate || b.createdAt || '').localeCompare(a.examDate || a.createdAt || ''));
}

export function localGetHydratedAttempt(uid: string, attemptId: string): HydratedExamAttempt | null {
  const store = loadStore();
  const att = store.attempts[uid]?.[attemptId];
  if (!att || att.ownerUid !== uid) return null;
  return {
    ...att,
    attemptSummary: ensureAttemptSummary(att),
  };
}

export function localToggleStrategy(
  uid: string,
  attemptId: string,
  strategyId: string,
  completed: boolean
): void {
  const store = loadStore();
  const att = store.attempts[uid]?.[attemptId];
  if (!att || att.ownerUid !== uid) {
    throw Object.assign(new Error('Attempt not found.'), { statusCode: 404, code: 'ATTEMPT_NOT_FOUND' });
  }
  const target = att.strategies.find((s) => s.strategyId === strategyId);
  if (!target) {
    throw Object.assign(new Error('Strategy not found.'), { statusCode: 404, code: 'STRATEGY_NOT_FOUND' });
  }
  target.completed = completed;
  att.updatedAt = new Date().toISOString();
  saveStore(store);
  if (completed) {
    localRecordActivity(uid, 'strategy_completed');
  }
}

export function localConfirmMistake(uid: string, attemptId: string, mistakeId: string): void {
  const store = loadStore();
  const att = store.attempts[uid]?.[attemptId];
  if (!att || att.ownerUid !== uid) {
    throw Object.assign(new Error('Attempt not found.'), { statusCode: 404, code: 'ATTEMPT_NOT_FOUND' });
  }
  const target = att.mistakes.find((m) => m.mistakeId === mistakeId);
  if (target) {
    target.needsConfirmation = false;
    att.updatedAt = new Date().toISOString();
    saveStore(store);
  }
}

export function localDeleteAttempt(uid: string, attemptId: string): void {
  const store = loadStore();
  if (store.attempts[uid]?.[attemptId]) {
    delete store.attempts[uid][attemptId];
    saveStore(store);
  }
}

export function localListDailyActivity(uid: string): DailyActivityRecord[] {
  const store = loadStore();
  return Object.values(store.dailyActivity[uid] ?? {}).sort((a, b) =>
    b.activityDate.localeCompare(a.activityDate)
  );
}

export function localDeleteAllUserData(uid: string): void {
  const store = loadStore();
  delete store.profiles[uid];
  delete store.attempts[uid];
  delete store.dailyActivity[uid];
  saveStore(store);
}
