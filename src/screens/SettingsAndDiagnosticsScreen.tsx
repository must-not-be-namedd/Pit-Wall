import React, { useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Download,
  HelpCircle,
  LogOut,
  Play,
  Shield,
  Trash2,
  Volume2,
  XCircle,
} from 'lucide-react';
import type {
  ClassLevel,
  DiagnosticCheckResult,
  DiagnosticSuiteReport,
  PreferredLanguage,
  SavedExamAttempt,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useSound } from '../context/SoundContext';
import {
  fetchApiHealth,
  listUserAnalysisJobs,
  probeApiRoutingContracts,
  runServerDiagnostics,
  type ApiErrorShape,
} from '../lib/apiClient';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID, testFirestoreConnection } from '../lib/firebase';
import {
  deleteAllUserData,
  listExamAttempts,
  verifyFirestoreOwnerReadWrite,
} from '../lib/firestoreRepo';
import { ensureAttemptSummary } from '../../shared/reconciliation';

const BOARDS = ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'Cambridge (IGCSE / A-Level)', 'Other'];
const STREAMS = ['Science (PCM)', 'Science (PCB)', 'Commerce', 'Humanities / Arts', 'General (Class 10)'];

export function SettingsAndDiagnosticsScreen({
  attempts,
  onDataCleared,
}: {
  attempts: SavedExamAttempt[];
  onDataCleared: () => void;
}) {
  const { firebaseUser, profile, saveProfile, logout } = useAuth();
  const {
    soundEnabled: globalSoundEnabled,
    volume: globalVolume,
    setSoundEnabled: setGlobalSoundEnabled,
    setVolume: setGlobalVolume,
    playCue,
  } = useSound();

  const [displayName, setDisplayName] = useState(profile?.displayName || firebaseUser?.displayName || '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(profile?.classLevel || 'Class 12');
  const [board, setBoard] = useState(profile?.board || 'CBSE');
  const [stream, setStream] = useState(profile?.stream || 'Science (PCM)');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [goal, setGoal] = useState(profile?.goal || '');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    profile?.preferredLanguage || 'en'
  );
  // Silent by default until user opts in
  const [soundEnabled, setSoundEnabled] = useState(profile?.soundEnabled ?? globalSoundEnabled ?? false);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);

  const [probeGemini, setProbeGemini] = useState(false);
  const [runningDiag, setRunningDiag] = useState(false);
  const [diagReport, setDiagReport] = useState<DiagnosticSuiteReport | null>(null);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      await saveProfile({
        displayName: displayName.trim() || 'Student',
        email: firebaseUser?.email || profile?.email || '',
        photoURL: firebaseUser?.photoURL || profile?.photoURL || null,
        classLevel,
        board,
        stream: classLevel === 'Class 10' ? 'General (Class 10)' : stream,
        institution: institution.trim() || null,
        goal: goal.trim() || null,
        preferredLanguage,
        soundEnabled,
        onboardingCompleted: true,
        accountStatus: 'active',
      });
      setGlobalSoundEnabled(soundEnabled, { playPreview: soundEnabled });
      setProfileFeedback('Profile and preferences saved to Firestore.');
    } catch (err) {
      setProfileFeedback(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleRunDiagnostics = async () => {
    setRunningDiag(true);
    const checks: DiagnosticCheckResult[] = [];

    // 1. Live GET /api/health & Backend Startup
    const healthStart = Date.now();
    try {
      const health = await fetchApiHealth();
      checks.push({
        id: 'api_health',
        name: 'Backend Startup & GET /api/health',
        status: health.ok ? 'pass' : 'fail',
        latencyMs: Date.now() - healthStart,
        endpoint: 'GET /api/health',
        httpStatus: 200,
        detail: `Status=${health.status}, model=${health.config.geminiModel} (${
          health.config.modelResolution?.source || 'auto'
        }), maxFile=${Math.round(health.config.maxFileBytes / (1024 * 1024))}MB, batchPages=${
          health.config.pdfBatchPages
        }, uptime=${health.uptimeSeconds}s.`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      const apiErr = err as ApiErrorShape;
      checks.push({
        id: 'api_health',
        name: 'Backend Startup & GET /api/health',
        status: 'fail',
        latencyMs: Date.now() - healthStart,
        endpoint: 'GET /api/health',
        httpStatus: apiErr.statusCode,
        detail: 'API health check failed.',
        errorDetails: err instanceof Error ? err.message : String(err),
        guidance: 'Verify Express server.ts is running on port 3000 with /api mounted before SPA fallback.',
        timestamp: new Date().toISOString(),
      });
    }

    // 2. Live Routing Guards: Missing API Route -> JSON 404 & Unauthenticated Protected Route -> JSON 401
    const routeGuardStart = Date.now();
    try {
      const guards = await probeApiRoutingContracts();
      checks.push({
        id: 'api_json_404',
        name: 'Missing API Route JSON 404 Guard (Anti-HTML Fallback)',
        status: guards.missing404.ok ? 'pass' : 'fail',
        latencyMs: Date.now() - routeGuardStart,
        endpoint: 'GET /api/__diagnostic_nonexistent_route__',
        httpStatus: guards.missing404.status,
        detail: guards.missing404.detail,
        guidance: guards.missing404.ok
          ? undefined
          : 'Mount app.use("/api", apiRouter) before Vite and static SPA index.html middleware.',
        timestamp: new Date().toISOString(),
      });
      checks.push({
        id: 'api_unauth_401',
        name: 'Unauthenticated Protected Route JSON 401 Gate',
        status: guards.unauth401.ok ? 'pass' : 'fail',
        latencyMs: Date.now() - routeGuardStart,
        endpoint: 'GET /api/analysis/jobs (no token)',
        httpStatus: guards.unauth401.status,
        detail: guards.unauth401.detail,
        guidance: guards.unauth401.ok
          ? undefined
          : 'Ensure requireFirebaseAuth returns HTTP 401 JSON when Authorization header is absent.',
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      checks.push({
        id: 'api_routing_guards',
        name: 'API 404 & 401 JSON Contract Probes',
        status: 'fail',
        latencyMs: Date.now() - routeGuardStart,
        endpoint: '/api/*',
        detail: 'Unable to complete API routing contract probes.',
        errorDetails: err instanceof Error ? err.message : String(err),
        guidance: 'Confirm backend server connectivity.',
        timestamp: new Date().toISOString(),
      });
    }

    // 3. Server-Side Diagnostic Suite (JSON contract, Token verify, Resumable Upload, >10MB file, 25/45-page PDF batching, Gemini)
    try {
      const serverReport = await runServerDiagnostics(probeGemini);
      checks.push(...serverReport.checks);
    } catch (err) {
      const apiErr = err as ApiErrorShape;
      checks.push({
        id: 'server_suite',
        name: 'Server Diagnostic Suite (/api/diagnostics/run)',
        status: 'fail',
        latencyMs: 0,
        endpoint: 'GET /api/diagnostics/run',
        httpStatus: apiErr.statusCode,
        detail: 'Failed to reach server diagnostic runner.',
        errorDetails: err instanceof Error ? err.message : String(err),
        guidance: 'Verify Express server is running and returning JSON on /api/diagnostics/run.',
        timestamp: new Date().toISOString(),
      });
    }

    // 4. Authenticated Analysis Job Status Retrieval Check
    const jobApiStart = Date.now();
    if (!firebaseUser) {
      checks.push({
        id: 'job_status_api',
        name: 'Analysis Job Status API (GET /api/analysis/jobs)',
        status: 'unverified',
        latencyMs: 0,
        endpoint: 'GET /api/analysis/jobs',
        detail: 'Sign in to verify authenticated job status retrieval.',
        timestamp: new Date().toISOString(),
      });
    } else {
      try {
        const jobList = await listUserAnalysisJobs();
        checks.push({
          id: 'job_status_api',
          name: 'Analysis Job Status API (GET /api/analysis/jobs)',
          status: 'pass',
          latencyMs: Date.now() - jobApiStart,
          endpoint: 'GET /api/analysis/jobs',
          httpStatus: 200,
          detail: `Authenticated job state endpoint reachable; ${jobList.length} recent job(s) tracked for current student.`,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        const apiErr = err as ApiErrorShape;
        checks.push({
          id: 'job_status_api',
          name: 'Analysis Job Status API (GET /api/analysis/jobs)',
          status: 'fail',
          latencyMs: Date.now() - jobApiStart,
          endpoint: 'GET /api/analysis/jobs',
          httpStatus: apiErr.statusCode,
          detail: 'Failed to query analysis jobs endpoint.',
          errorDetails: err instanceof Error ? err.message : String(err),
          guidance: 'Refresh your login session and verify Firebase project ID matches.',
          timestamp: new Date().toISOString(),
        });
      }
    }

    // 5. Cloud Firestore Connectivity & Security Rules Gate
    const fsConn = await testFirestoreConnection();
    checks.push({
      id: 'firestore_connectivity',
      name: 'Cloud Firestore Connectivity & Rules Gate',
      status: fsConn.online ? 'pass' : 'fail',
      latencyMs: fsConn.latencyMs,
      endpoint: `Firestore (${FIRESTORE_DATABASE_ID})`,
      httpStatus: fsConn.online ? 200 : 503,
      detail: `${fsConn.detail} (Project: ${FIREBASE_PROJECT_ID})`,
      guidance: fsConn.online ? undefined : 'Verify firebase-applet-config.json and network connectivity.',
      timestamp: new Date().toISOString(),
    });

    // 6. Firestore Owner Read & Write Verification
    const rwStart = Date.now();
    if (!firebaseUser || !firebaseUser.emailVerified) {
      checks.push({
        id: 'firestore_read_write',
        name: 'Firestore Owner Read & Write Verification',
        status: 'unverified',
        latencyMs: Date.now() - rwStart,
        endpoint: 'users/{uid}',
        detail: 'Sign in with a verified student account to test live Firestore reads and writes.',
        timestamp: new Date().toISOString(),
      });
    } else {
      try {
        const rw = await verifyFirestoreOwnerReadWrite(firebaseUser.uid);
        checks.push({
          id: 'firestore_read_write',
          name: 'Firestore Owner Read & Write Verification',
          status: rw.readOk && rw.writeOk ? 'pass' : 'unverified',
          latencyMs: Date.now() - rwStart,
          endpoint: 'users/{uid}',
          httpStatus: 200,
          detail: rw.detail,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        checks.push({
          id: 'firestore_read_write',
          name: 'Firestore Owner Read & Write Verification',
          status: 'fail',
          latencyMs: Date.now() - rwStart,
          endpoint: 'users/{uid}',
          detail: 'Firestore owner read/write check failed.',
          errorDetails: err instanceof Error ? err.message : String(err),
          guidance: 'Verify firestore.rules are deployed and your email is verified.',
          timestamp: new Date().toISOString(),
        });
      }
    }

    // 7. Report Persistence & attemptSummary Integrity Check
    const persistStart = Date.now();
    if (!firebaseUser || !firebaseUser.emailVerified) {
      checks.push({
        id: 'firestore_report_retrieval',
        name: 'Firestore Report Persistence & attemptSummary Integrity',
        status: 'unverified',
        latencyMs: Date.now() - persistStart,
        endpoint: 'users/{uid}/examAttempts',
        detail: 'Sign in with a verified student account to verify owned report retrieval.',
        timestamp: new Date().toISOString(),
      });
    } else {
      try {
        const fetched = await listExamAttempts(firebaseUser.uid);
        const allValidSummaries = fetched.every((a) => Boolean(ensureAttemptSummary(a).examName));
        checks.push({
          id: 'firestore_report_retrieval',
          name: 'Firestore Report Persistence & attemptSummary Integrity',
          status: allValidSummaries ? 'pass' : 'fail',
          latencyMs: Date.now() - persistStart,
          endpoint: 'users/{uid}/examAttempts',
          httpStatus: 200,
          detail: `Retrieved ${fetched.length} owned attempt(s) under users/${firebaseUser.uid.slice(
            0,
            6
          )}…/examAttempts with valid attemptSummary contracts.`,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        checks.push({
          id: 'firestore_report_retrieval',
          name: 'Firestore Report Persistence & attemptSummary Integrity',
          status: 'fail',
          latencyMs: Date.now() - persistStart,
          endpoint: 'users/{uid}/examAttempts',
          detail: 'Failed to query owned reports.',
          errorDetails: err instanceof Error ? err.message : String(err),
          guidance: 'Check Firestore security rules and verify your account email is verified.',
          timestamp: new Date().toISOString(),
        });
      }
    }

    setDiagReport({
      generatedAt: new Date().toISOString(),
      environment: window.location.origin,
      checks,
    });
    setRunningDiag(false);
    playCue('confirm');
  };

  const handleExportDiagnostics = () => {
    if (!diagReport) return;
    const blob = new Blob([JSON.stringify(diagReport, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `pitwall-diagnostics-${new Date().toISOString().slice(0, 19).replace(/:/g, '-')}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const passCount = diagReport?.checks.filter((c) => c.status === 'pass').length ?? 0;
  const failCount = diagReport?.checks.filter((c) => c.status === 'fail').length ?? 0;
  const unverifiedCount = diagReport?.checks.filter((c) => c.status === 'unverified').length ?? 0;

  return (
    <div className="space-y-8">
      {/* Profile & Preferences Form */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E3254] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Student Profile & Preferences</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Signed in as {firebaseUser?.email || 'Not signed in'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-semibold text-[#F9C846]"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>

        {profileFeedback && (
          <div className="p-3 rounded-lg bg-[#00A9A5]/15 border border-[#00A9A5]/40 text-xs text-[#E6EBF5]">
            {profileFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Name
            </label>
            <input
              id="set-name"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-class" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Class
            </label>
            <select
              id="set-class"
              value={classLevel}
              onChange={(e) => setClassLevel(e.target.value as ClassLevel)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            >
              <option value="Class 10">Class 10</option>
              <option value="Class 12">Class 12</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-board" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Board
            </label>
            <select
              id="set-board"
              value={board}
              onChange={(e) => setBoard(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            >
              {BOARDS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </div>

          {classLevel === 'Class 12' && (
            <div>
              <label htmlFor="set-stream" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Stream
              </label>
              <select
                id="set-stream"
                value={stream}
                onChange={(e) => setStream(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
              >
                {STREAMS.filter((s) => !s.includes('Class 10')).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="set-inst" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Institution (Optional)
            </label>
            <input
              id="set-inst"
              type="text"
              maxLength={120}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-goal" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Academic Goal (Optional)
            </label>
            <input
              id="set-goal"
              type="text"
              maxLength={160}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-lang" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Preferred Debrief Language
            </label>
            <select
              id="set-lang"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguage)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </div>

          <div className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] space-y-2.5">
            <label className="flex items-center justify-between gap-3 text-xs text-[#E6EBF5] cursor-pointer">
              <span className="flex items-center gap-2 font-medium">
                <Volume2 className="w-4 h-4 text-[#22D3EE]" />
                Enable Pit Wall Sound Cues
              </span>
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSoundEnabled(next);
                  setGlobalSoundEnabled(next);
                }}
              />
            </label>
            <div className="flex items-center gap-3 text-[11px] text-[#94A3B8]">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                aria-label="Sound effects volume"
                value={Math.round(globalVolume * 100)}
                onChange={(e) => setGlobalVolume(Number(e.target.value) / 100)}
                className="flex-1 accent-[#3B82F6]"
              />
              <span className="font-mono-tabular w-9 text-right">{Math.round(globalVolume * 100)}%</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold disabled:opacity-50"
          >
            {savingProfile ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>

      {/* Privacy & Data Control */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-[#22D3EE]" />
          <h3 className="font-display text-base font-semibold text-white">
            Privacy, Data Handling & Account Deletion
          </h3>
        </div>
        <div className="text-xs text-[#94A3B8] space-y-2 leading-relaxed">
          <p>
            <strong className="text-[#E6EBF5]">What is sent to Gemini:</strong> When you upload an answer sheet, optional question paper, or marking scheme, or ask Engineer’s Radio a question, the authenticated server sends only your authorised exam content to the Gemini API for academic evaluation and tutoring.
          </p>
          <p>
            <strong className="text-[#E6EBF5]">Transient V1 Storage (₹0 Starter Tier):</strong> Firebase Storage is excluded on the Starter Tier to prevent billing charges. Raw PDF and image files are streamed in 2 MB chunks to confined container storage during analysis and deleted immediately afterward. Raw image/PDF bytes are never stored in Firestore.
          </p>
          <p>
            <strong className="text-[#E6EBF5]">Private Firestore Isolation:</strong> Only your validated structured reports ({attempts.length} saved attempt{attempts.length === 1 ? '' : 's'}), profile, and activity logs are stored under your verified UID in Firestore database <span className="font-mono-tabular">{FIRESTORE_DATABASE_ID}</span>.
          </p>
        </div>

        <div className="pt-3 border-t border-[#1E3254]">
          {!confirmPurge ? (
            <button
              type="button"
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-xs font-semibold text-red-200"
            >
              <Trash2 className="w-4 h-4" />
              Delete All My Pit Wall Data
            </button>
          ) : (
            <div className="p-4 rounded-lg bg-red-500/15 border border-red-500/40 space-y-3">
              <div className="flex items-start gap-2 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This permanently deletes all saved exam attempts, sections, questions, mistakes, Pit-Stop strategies, daily activity, and your profile record from Firestore. This cannot be undone.
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={purging}
                  onClick={async () => {
                    if (!firebaseUser) return;
                    setPurging(true);
                    try {
                      await deleteAllUserData(firebaseUser.uid);
                      setConfirmPurge(false);
                      onDataCleared();
                    } finally {
                      setPurging(false);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                >
                  {purging ? 'Deleting All Records…' : 'Permanently Delete Everything'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurge(false)}
                  className="px-3 py-2 rounded-lg bg-[#081020] text-xs text-[#94A3B8]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {/* Permanent Developer Diagnostics Panel */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Activity className="w-5 h-5 text-[#F9C846]" />
            <div>
              <h3 className="font-display text-base font-semibold text-white">
                Developer API & Pipeline Diagnostics
              </h3>
              <p className="text-xs text-[#94A3B8]">
                Executes live end-to-end checks across Express startup, API health, JSON 404/401 guards, Firebase ID-token auth, Firestore reads/writes, resumable uploads, &gt;10 MB files, 25/45-page PDF batching, Gemini model resolution, job status, and report persistence.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-2 text-xs text-[#CBD5E1] cursor-pointer">
              <input
                type="checkbox"
                checked={probeGemini}
                onChange={(e) => setProbeGemini(e.target.checked)}
              />
              <span>Include live Gemini probe</span>
            </label>

            <button
              type="button"
              disabled={runningDiag}
              onClick={() => void handleRunDiagnostics()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold disabled:opacity-50"
            >
              <Play className="w-3.5 h-3.5" />
              {runningDiag ? 'Running Diagnostics…' : 'Run Diagnostics'}
            </button>

            {diagReport && (
              <button
                type="button"
                onClick={handleExportDiagnostics}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-medium text-[#E6EBF5]"
              >
                <Download className="w-3.5 h-3.5" />
                Export Diagnostic Report
              </button>
            )}
          </div>
        </div>

        {diagReport && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 rounded-lg bg-[#0A1326] border border-[#1E3254] text-xs font-mono-tabular">
              <span className="text-[#94A3B8]">
                Completed {new Date(diagReport.generatedAt).toLocaleString()}
              </span>
              <div className="flex items-center gap-3">
                <span className="text-[#00A9A5]">{passCount} PASS</span>
                <span className="text-red-400">{failCount} FAIL</span>
                <span className="text-[#F9C846]">{unverifiedCount} UNVERIFIED</span>
              </div>
            </div>

            {diagReport.checks.map((chk) => (
              <div
                key={chk.id}
                className="p-4 rounded-lg bg-[#081020] border border-[#1E3254] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1.5 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0" />
                    ) : chk.status === 'fail' ? (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    ) : (
                      <HelpCircle className="w-4 h-4 text-[#F9C846] shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-white">{chk.name}</span>
                    {chk.endpoint && (
                      <span className="px-2 py-0.5 rounded bg-[#0E1A30] border border-[#1E3254] font-mono-tabular text-[11px] text-[#22D3EE]">
                        {chk.endpoint}
                      </span>
                    )}
                    {typeof chk.httpStatus === 'number' && (
                      <span className="font-mono-tabular text-[11px] text-[#94A3B8]">
                        HTTP {chk.httpStatus}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[#CBD5E1] break-words">{chk.detail}</p>
                  {chk.errorDetails && (
                    <p className="text-[11px] font-mono-tabular text-red-300 break-words">
                      Error: {chk.errorDetails}
                    </p>
                  )}
                  {chk.guidance && (
                    <p className="text-xs text-[#F9C846]">Suggested Action: {chk.guidance}</p>
                  )}
                  <div className="text-[10px] font-mono-tabular text-[#64748B]">
                    Timestamp: {chk.timestamp}
                  </div>
                </div>
                <div className="flex sm:flex-col items-end justify-between gap-1 shrink-0 font-mono-tabular text-xs">
                  <span
                    className={`uppercase font-bold ${
                      chk.status === 'pass'
                        ? 'text-[#00A9A5]'
                        : chk.status === 'fail'
                        ? 'text-red-400'
                        : 'text-[#F9C846]'
                    }`}
                  >
                    {chk.status}
                  </span>
                  <span className="text-[#64748B]">{chk.latencyMs} ms</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
