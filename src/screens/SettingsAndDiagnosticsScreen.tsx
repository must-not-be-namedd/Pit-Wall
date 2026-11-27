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
  XCircle,
} from 'lucide-react';
import type {
  ClassLevel,
  DiagnosticCheckResult,
  DiagnosticSuiteReport,
  PreferredLanguage,
  SavedExamAttempt,
  UserProfile,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { fetchApiHealth, runServerDiagnostics } from '../lib/apiClient';
import { FIREBASE_PROJECT_ID, FIRESTORE_DATABASE_ID, testFirestoreConnection } from '../lib/firebase';
import { deleteAllUserData, listExamAttempts } from '../lib/firestoreRepo';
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

  const [displayName, setDisplayName] = useState(profile?.displayName || firebaseUser?.displayName || '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(profile?.classLevel || 'Class 12');
  const [board, setBoard] = useState(profile?.board || 'CBSE');
  const [stream, setStream] = useState(profile?.stream || 'Science (PCM)');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [goal, setGoal] = useState(profile?.goal || '');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    profile?.preferredLanguage || 'en'
  );
  const [soundEnabled, setSoundEnabled] = useState(profile?.soundEnabled ?? true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  // Account data deletion confirmation
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);

  // Permanent Developer Diagnostics Panel state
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

    // 1. Live /api/health & JSON validation
    const healthStart = Date.now();
    try {
      const health = await fetchApiHealth();
      checks.push({
        id: 'api_health',
        name: 'GET /api/health (JSON & Availability)',
        status: health.ok ? 'pass' : 'fail',
        latencyMs: Date.now() - healthStart,
        detail: `Status: ${health.status}, model=${health.config.geminiModel}, maxFile=${Math.round(
          health.config.maxFileBytes / (1024 * 1024)
        )}MB, batchPages=${health.config.pdfBatchPages}, uptime=${health.uptimeSeconds}s.`,
        timestamp: new Date().toISOString(),
      });
    } catch (err) {
      checks.push({
        id: 'api_health',
        name: 'GET /api/health (JSON & Availability)',
        status: 'fail',
        latencyMs: Date.now() - healthStart,
        detail: err instanceof Error ? err.message : 'Health check failed.',
        guidance: 'Verify Express server.ts is running on port 3000 with /api mounted before SPA fallback.',
        timestamp: new Date().toISOString(),
      });
    }

    // 2. Server-side diagnostics suite (Auth, Upload+MagicByte+Cleanup, 25-page PDF batching, Gemini)
    try {
      const serverReport = await runServerDiagnostics(probeGemini);
      checks.push(...serverReport.checks);
    } catch (err) {
      checks.push({
        id: 'server_suite',
        name: 'Server Diagnostic Suite (/api/diagnostics/run)',
        status: 'fail',
        latencyMs: 0,
        detail: err instanceof Error ? err.message : 'Failed to reach /api/diagnostics/run.',
        timestamp: new Date().toISOString(),
      });
    }

    // 3. Live Firestore connectivity check
    const fsConn = await testFirestoreConnection();
    checks.push({
      id: 'firestore_connectivity',
      name: 'Cloud Firestore Connectivity & Rules Gate',
      status: fsConn.online ? 'pass' : 'fail',
      latencyMs: fsConn.latencyMs,
      detail: `${fsConn.detail} (Project: ${FIREBASE_PROJECT_ID})`,
      guidance: fsConn.online ? undefined : 'Verify firebase-applet-config.json and network connectivity.',
      timestamp: new Date().toISOString(),
    });

    // 4. Report Persistence & Retrieval check (attemptSummary integrity)
    const persistStart = Date.now();
    if (!firebaseUser || !firebaseUser.emailVerified) {
      checks.push({
        id: 'firestore_report_retrieval',
        name: 'Firestore Report Persistence & Retrieval',
        status: 'unverified',
        latencyMs: Date.now() - persistStart,
        detail: 'Sign in with a verified student account to verify owned report retrieval.',
        timestamp: new Date().toISOString(),
      });
    } else {
      try {
        const fetched = await listExamAttempts(firebaseUser.uid);
        const allValidSummaries = fetched.every((a) => Boolean(ensureAttemptSummary(a).examName));
        checks.push({
          id: 'firestore_report_retrieval',
          name: 'Firestore Report Persistence & Retrieval',
          status: allValidSummaries ? 'pass' : 'fail',
          latencyMs: Date.now() - persistStart,
          detail: `Retrieved ${fetched.length} owned attempt(s) under users/${firebaseUser.uid.slice(
            0,
            6
          )}…/examAttempts with valid attemptSummary contracts.`,
          timestamp: new Date().toISOString(),
        });
      } catch (err) {
        checks.push({
          id: 'firestore_report_retrieval',
          name: 'Firestore Report Persistence & Retrieval',
          status: 'fail',
          latencyMs: Date.now() - persistStart,
          detail: err instanceof Error ? err.message : 'Failed to query owned reports.',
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

          <div className="flex items-end">
            <label className="flex items-center gap-3 w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-xs text-[#E6EBF5] cursor-pointer">
              <input
                type="checkbox"
                checked={soundEnabled}
                onChange={(e) => setSoundEnabled(e.target.checked)}
              />
              <span>Engineer’s Radio audio cue (user-triggered only)</span>
            </label>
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
            <strong className="text-[#E6EBF5]">What is sent to Gemini:</strong> When you upload an answer sheet, optional question paper, or marking scheme, the authenticated server sends those pages to the Gemini API solely for structured examination evaluation. Review the current Gemini API free-tier data-use terms before uploading sensitive real student papers.
          </p>
          <p>
            <strong className="text-[#E6EBF5]">Transient V1 Storage:</strong> Raw PDF and image files are held temporarily during analysis and deleted immediately afterward. Raw image/PDF bytes are never written to Firestore.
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
                  This permanently deletes all saved exam attempts, sections, mistakes, Pit-Stop strategies, daily activity, and your profile record from Firestore. This cannot be undone.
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
                Executes live checks across Express API routing, JSON contracts, Firebase Auth, chunked uploads, 25-page PDF batching, Gemini connectivity, and Firestore persistence. Never exposes keys or student papers.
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
                Export JSON
              </button>
            )}
          </div>
        </div>

        {diagReport && (
          <div className="space-y-2.5">
            <div className="text-[11px] font-mono-tabular text-[#64748B]">
              Run completed at {new Date(diagReport.generatedAt).toLocaleString()}
            </div>
            {diagReport.checks.map((chk) => (
              <div
                key={chk.id}
                className="p-4 rounded-lg bg-[#081020] border border-[#1E3254] flex flex-col sm:flex-row sm:items-start justify-between gap-3"
              >
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2">
                    {chk.status === 'pass' ? (
                      <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0" />
                    ) : chk.status === 'fail' ? (
                      <XCircle className="w-4 h-4 text-red-400 shrink-0" />
                    ) : (
                      <HelpCircle className="w-4 h-4 text-[#F9C846] shrink-0" />
                    )}
                    <span className="text-sm font-semibold text-white">{chk.name}</span>
                  </div>
                  <p className="text-xs text-[#CBD5E1] break-words">{chk.detail}</p>
                  {chk.guidance && (
                    <p className="text-xs text-[#F9C846]">Guidance: {chk.guidance}</p>
                  )}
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
