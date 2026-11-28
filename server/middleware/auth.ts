import fs from 'node:fs';
import path from 'node:path';
import type { NextFunction, Request, Response } from 'express';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  isLocalAuthEnabled,
  isLocalTokenFormat,
  verifyLocalToken,
} from '../services/localAuthAndStore';
import { logWarn } from '../utils/logger';

export interface VerifiedAuthUser {
  uid: string;
  email: string | null;
  emailVerified: boolean;
}

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      authUser?: VerifiedAuthUser;
    }
  }
}

interface FirebaseAppletConfig {
  projectId?: string;
  firestoreDatabaseId?: string;
}

let cachedProjectId: string | null = null;

export function loadFirebaseProjectConfig(): FirebaseAppletConfig {
  const envProjectId = (
    process.env.FIREBASE_PROJECT_ID ||
    process.env.VITE_FIREBASE_PROJECT_ID ||
    ''
  ).trim();
  const envDbId = (
    process.env.FIRESTORE_DATABASE_ID ||
    process.env.VITE_FIREBASE_DATABASE_ID ||
    ''
  ).trim();

  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  let fileCfg: FirebaseAppletConfig = {};
  if (fs.existsSync(configPath)) {
    try {
      fileCfg = JSON.parse(fs.readFileSync(configPath, 'utf8')) as FirebaseAppletConfig;
    } catch {
      fileCfg = {};
    }
  }
  return {
    projectId: envProjectId || fileCfg.projectId,
    firestoreDatabaseId: envDbId || fileCfg.firestoreDatabaseId,
  };
}

function getFirebaseAdminAuth() {
  const cfg = loadFirebaseProjectConfig();
  const projectId = cfg.projectId;
  if (!projectId || projectId === 'remixed-project-id' || projectId.startsWith('YOUR_FIREBASE_')) {
    throw new Error('Firebase project is not provisioned in environment variables or firebase-applet-config.json.');
  }
  cachedProjectId = projectId;
  const app = getApps().length ? getApp() : initializeApp({ projectId });
  return getAuth(app);
}

export function getConfiguredFirebaseProjectId(): string | null {
  if (cachedProjectId) return cachedProjectId;
  const cfg = loadFirebaseProjectConfig();
  if (cfg.projectId && cfg.projectId !== 'remixed-project-id') {
    cachedProjectId = cfg.projectId;
    return cachedProjectId;
  }
  return null;
}

/**
 * Verifies a Firebase ID token using Google's public certs (no IAM required, works on Starter Tier).
 */
export async function verifyBearerToken(authHeader: string | undefined): Promise<VerifiedAuthUser> {
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    throw Object.assign(new Error('Missing Authorization Bearer token.'), { statusCode: 401, code: 'AUTH_REQUIRED' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    throw Object.assign(new Error('Empty Authorization Bearer token.'), { statusCode: 401, code: 'AUTH_REQUIRED' });
  }

  // Local development signed session token (strictly disabled on Cloud Run / K_SERVICE)
  if (isLocalAuthEnabled() && isLocalTokenFormat(token)) {
    const localUser = verifyLocalToken(token);
    return {
      uid: localUser.uid,
      email: localUser.email,
      emailVerified: true,
    };
  }

  const adminAuth = getFirebaseAdminAuth();
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    return {
      uid: decoded.uid,
      email: decoded.email ?? null,
      emailVerified: Boolean(decoded.email_verified),
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Invalid or expired Firebase ID token.';
    throw Object.assign(new Error(`Authentication failed: ${message}`), {
      statusCode: 401,
      code: 'AUTH_INVALID_TOKEN',
    });
  }
}

/**
 * Express middleware that requires a valid Firebase ID token and attaches req.authUser.
 * Never trusts any UID passed in the request body or query string.
 */
export async function requireFirebaseAuth(req: Request, res: Response, next: NextFunction): Promise<void> {
  try {
    const user = await verifyBearerToken(req.headers.authorization);
    req.authUser = user;
    next();
  } catch (err: unknown) {
    const status = (err as { statusCode?: number })?.statusCode ?? 401;
    const code = (err as { code?: string })?.code ?? 'AUTH_FAILED';
    const message = err instanceof Error ? err.message : 'Authentication required.';
    logWarn({
      requestId: req.requestId,
      operation: 'auth.verify',
      statusCode: status,
      errorCode: code,
      detail: message,
    });
    res.status(status).json({
      ok: false,
      error: {
        code,
        message,
      },
      requestId: req.requestId,
    });
  }
}
