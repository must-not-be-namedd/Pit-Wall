import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Database, Loader2 } from 'lucide-react';
import type {
  AnalysisJobResponse,
  DailyActivityRecord,
  ExamMetadata,
  ExamMistakeRecord,
  HydratedExamAttempt,
  InputMode,
  PitStopStrategyRecord,
  SavedExamAttempt,
} from '../shared/types';
import { AppShell, type AppRoute } from './components/AppShell';
import { EngineersRadioChat } from './components/EngineersRadioChat';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthProvider, useAuth } from './context/AuthContext';
import { SoundProvider, useSound } from './context/SoundContext';
import { fetchAnalysisJob } from './lib/apiClient';
import {
  buildAllDemoDataset,
  confirmDemoMistake,
  getDemoAttemptIdForSubject,
  getStoredDemoMode,
  hydrateUnverifiedAttemptForDemo,
  hydrateUnverifiedDetailForDemo,
  isDemoAttemptId,
  setStoredDemoMode,
  toggleDemoStrategy,
} from './lib/demoMockData';
import {
  confirmMistakeItem,
  deleteExamAttempt,
  getHydratedExamAttempt,
  listDailyActivity,
  listExamAttempts,
  loadMistakesAndStrategiesForAttempts,
  saveValidatedExamReport,
  toggleStrategyCompletion,
} from './lib/firestoreRepo';
import { AuthScreen } from './screens/AuthScreen';
import { DashboardScreen } from './screens/DashboardScreen';
import { DebriefWorkspace, type DebriefTab } from './screens/DebriefScreens';
import {
  ExamSetupScreen,
  LiveAnalysisScreen,
  PaperUploadOrManualScreen,
} from './screens/ExamWorkflowScreens';
import { HistoryScreen } from './screens/HistoryScreen';
import { ProfileSetupScreen } from './screens/ProfileSetupScreen';
import { ProgressScreen } from './screens/ProgressScreen';
import { SettingsAndDiagnosticsScreen } from './screens/SettingsAndDiagnosticsScreen';
import { OnboardingScreen, WelcomeScreen } from './screens/WelcomeOnboardingScreens';

const ACTIVE_JOB_STORAGE_KEY = 'pitwall_active_job_id';

function PitWallAppContent() {
  const { firebaseUser, profile, authLoading, profileLoading, reloadProfile } = useAuth();
  const { syncFromProfile } = useSound();

  // Support ?autostart=1 to jump past Launch/Welcome straight to Sign-In / App
  const autostart =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('autostart') === '1';

  const [publicScreen, setPublicScreen] = useState<'welcome' | 'onboarding' | 'auth'>(
    autostart ? 'auth' : 'welcome'
  );
  const [route, setRoute] = useState<AppRoute>('dashboard');

  // Exam creation flow state
  const [draftMetadata, setDraftMetadata] = useState<ExamMetadata | null>(null);
  const [draftInputMode, setDraftInputMode] = useState<InputMode>('upload');
  const [activeJob, setActiveJob] = useState<AnalysisJobResponse | null>(null);

  // Persisted Firestore state
  const [attempts, setAttempts] = useState<SavedExamAttempt[]>([]);
  const [dailyActivity, setDailyActivity] = useState<DailyActivityRecord[]>([]);
  const [loadingAttempts, setLoadingAttempts] = useState(false);

  // Selected debrief state
  const [selectedAttempt, setSelectedAttempt] = useState<HydratedExamAttempt | null>(null);
  const [loadingDebrief, setLoadingDebrief] = useState(false);
  const [debriefTab, setDebriefTab] = useState<DebriefTab>('overview');

  // Global Engineer's Radio selected attempt context
  const [radioAttemptId, setRadioAttemptId] = useState<string>('');
  const [radioHydratedAttempt, setRadioHydratedAttempt] = useState<HydratedExamAttempt | null>(null);
  const [loadingRadioAttempt, setLoadingRadioAttempt] = useState(false);

  // Progress details cache
  const [mistakesByAttempt, setMistakesByAttempt] = useState<Record<string, ExamMistakeRecord[]>>({});
  const [strategiesByAttempt, setStrategiesByAttempt] = useState<
    Record<string, PitStopStrategyRecord[]>
  >({});
  const [loadingProgressDetails, setLoadingProgressDetails] = useState(false);

  // Demo Telemetry Showcase Mode (pre-populates all 12 dropdown subjects & hydrates unverified scores)
  const [demoMode, setDemoMode] = useState<boolean>(() => getStoredDemoMode());
  const [demoRevision, setDemoRevision] = useState(0);
  const [hiddenDemoIds, setHiddenDemoIds] = useState<Set<string>>(() => new Set());

  const handleToggleDemoMode = () => {
    const next = !demoMode;
    setDemoMode(next);
    setStoredDemoMode(next);
    if (!next && selectedAttempt && isDemoAttemptId(selectedAttempt.attemptId)) {
      setSelectedAttempt(null);
      if (
        route === 'debrief_overview' ||
        route === 'debrief_mistakes' ||
        route === 'debrief_strategy' ||
        route === 'debrief_radio'
      ) {
        setRoute('history');
      }
    }
  };

  const demoDataset = useMemo(
    () => buildAllDemoDataset(firebaseUser?.uid || 'demo_driver', profile?.classLevel || 'Class 12'),
    [firebaseUser?.uid, profile?.classLevel, demoRevision]
  );

  const effectiveAttempts = useMemo<SavedExamAttempt[]>(() => {
    if (!demoMode) return attempts;
    const hydratedReal = attempts.map((a) => hydrateUnverifiedAttemptForDemo(a));
    const visibleDemo = demoDataset.attempts.filter((d) => !hiddenDemoIds.has(d.attemptId));
    return [...hydratedReal, ...visibleDemo].sort((a, b) =>
      (b.examDate || b.createdAt || '').localeCompare(a.examDate || a.createdAt || '')
    );
  }, [demoMode, attempts, demoDataset.attempts, hiddenDemoIds]);

  const effectiveMistakesByAttempt = useMemo<Record<string, ExamMistakeRecord[]>>(() => {
    if (!demoMode) return mistakesByAttempt;
    return { ...demoDataset.mistakesByAttempt, ...mistakesByAttempt };
  }, [demoMode, demoDataset.mistakesByAttempt, mistakesByAttempt]);

  const effectiveStrategiesByAttempt = useMemo<Record<string, PitStopStrategyRecord[]>>(() => {
    if (!demoMode) return strategiesByAttempt;
    return { ...demoDataset.strategiesByAttempt, ...strategiesByAttempt };
  }, [demoMode, demoDataset.strategiesByAttempt, strategiesByAttempt]);

  const effectiveDailyActivity = useMemo<DailyActivityRecord[]>(() => {
    if (!demoMode) return dailyActivity;
    const byDate = new Map<string, DailyActivityRecord>();
    for (const d of demoDataset.dailyActivity) byDate.set(d.activityDate, d);
    for (const real of dailyActivity) {
      const existing = byDate.get(real.activityDate);
      if (existing) {
        byDate.set(real.activityDate, {
          ...real,
          analysisCount: Math.max(real.analysisCount, existing.analysisCount),
          strategiesCompletedCount: Math.max(
            real.strategiesCompletedCount,
            existing.strategiesCompletedCount
          ),
        });
      } else {
        byDate.set(real.activityDate, real);
      }
    }
    return Array.from(byDate.values()).sort((a, b) => b.activityDate.localeCompare(a.activityDate));
  }, [demoMode, dailyActivity, demoDataset.dailyActivity]);

  const isAuthenticatedAndVerified = Boolean(firebaseUser && firebaseUser.emailVerified);

  useEffect(() => {
    syncFromProfile(profile?.soundEnabled);
  }, [profile?.soundEnabled, syncFromProfile]);

  const refreshAttemptsAndActivity = useCallback(async () => {
    if (!firebaseUser || !firebaseUser.emailVerified) return;
    setLoadingAttempts(true);
    try {
      const [attList, actList] = await Promise.all([
        listExamAttempts(firebaseUser.uid),
        listDailyActivity(firebaseUser.uid),
      ]);
      setAttempts(attList);
      setDailyActivity(actList);
    } catch (err) {
      console.error('Failed to load attempts:', err);
    } finally {
      setLoadingAttempts(false);
    }
  }, [firebaseUser]);

  // Hydrate persisted attempts on verified sign-in AND recover any in-flight or persistence_failed job across browser refresh
  useEffect(() => {
    if (!isAuthenticatedAndVerified || !profile) return;
    void refreshAttemptsAndActivity();

    const savedJobId = sessionStorage.getItem(ACTIVE_JOB_STORAGE_KEY);
    if (savedJobId) {
      void fetchAnalysisJob(savedJobId)
        .then((job) => {
          if (job && !['cancelled'].includes(job.status)) {
            setActiveJob(job);
            setRoute('live_analysis');
          } else {
            sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
          }
        })
        .catch(() => {
          sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
        });
    }
  }, [isAuthenticatedAndVerified, profile, refreshAttemptsAndActivity]);

  // Hydrate selected report for global Engineer's Radio view
  useEffect(() => {
    if (route !== 'engineers_radio' || !firebaseUser) return;
    const effectiveId = radioAttemptId || selectedAttempt?.attemptId || effectiveAttempts[0]?.attemptId || '';
    if (!effectiveId) {
      setRadioHydratedAttempt(null);
      return;
    }
    if (radioAttemptId !== effectiveId) {
      setRadioAttemptId(effectiveId);
    }
    if (isDemoAttemptId(effectiveId)) {
      setRadioHydratedAttempt(demoDataset.hydratedById[effectiveId] ?? null);
      return;
    }
    if (selectedAttempt?.attemptId === effectiveId) {
      setRadioHydratedAttempt(selectedAttempt);
      return;
    }
    setLoadingRadioAttempt(true);
    void getHydratedExamAttempt(firebaseUser.uid, effectiveId)
      .then((hyd) => setRadioHydratedAttempt(hyd && demoMode ? hydrateUnverifiedDetailForDemo(hyd) : hyd))
      .finally(() => setLoadingRadioAttempt(false));
  }, [route, firebaseUser, radioAttemptId, selectedAttempt, effectiveAttempts, demoDataset.hydratedById, demoMode]);

  // Load subcollection details when entering Progress & Analytics
  useEffect(() => {
    if (route !== 'progress' || !firebaseUser || attempts.length === 0) return;
    setLoadingProgressDetails(true);
    void loadMistakesAndStrategiesForAttempts(
      firebaseUser.uid,
      attempts.map((a) => a.attemptId)
    )
      .then(({ mistakesByAttempt: mMap, strategiesByAttempt: sMap }) => {
        setMistakesByAttempt(mMap);
        setStrategiesByAttempt(sMap);
      })
      .finally(() => setLoadingProgressDetails(false));
  }, [route, firebaseUser, attempts]);

  const openAttempt = useCallback(
    async (attemptId: string, initialTab: DebriefTab = 'overview') => {
      if (!firebaseUser) return;
      setDebriefTab(initialTab);
      setRoute(
        initialTab === 'mistakes'
          ? 'debrief_mistakes'
          : initialTab === 'strategy'
          ? 'debrief_strategy'
          : initialTab === 'radio'
          ? 'debrief_radio'
          : 'debrief_overview'
      );
      if (isDemoAttemptId(attemptId)) {
        const demoHydrated = demoDataset.hydratedById[attemptId] ?? null;
        setSelectedAttempt(demoHydrated);
        return;
      }
      setLoadingDebrief(true);
      try {
        const hydrated = await getHydratedExamAttempt(firebaseUser.uid, attemptId);
        setSelectedAttempt(hydrated && demoMode ? hydrateUnverifiedDetailForDemo(hydrated) : hydrated);
      } finally {
        setLoadingDebrief(false);
      }
    },
    [firebaseUser, demoDataset.hydratedById, demoMode]
  );

  const handlePersistAndOpenReport = useCallback(
    async (completedJob: AnalysisJobResponse) => {
      if (!firebaseUser || !completedJob.report) {
        throw new Error('Missing authenticated session or validated report payload.');
      }
      const saved = await saveValidatedExamReport(firebaseUser.uid, completedJob.report);
      sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
      setActiveJob(null);
      await refreshAttemptsAndActivity();
      await openAttempt(saved.attemptId, 'overview');
    },
    [firebaseUser, refreshAttemptsAndActivity, openAttempt]
  );

  const handleToggleStrategy = async (strategyId: string, completed: boolean) => {
    if (!firebaseUser || !selectedAttempt) return;
    if (isDemoAttemptId(selectedAttempt.attemptId)) {
      toggleDemoStrategy(selectedAttempt.attemptId, strategyId, completed);
      setSelectedAttempt((prev) =>
        prev
          ? {
              ...prev,
              strategies: prev.strategies.map((s) =>
                s.strategyId === strategyId ? { ...s, completed } : s
              ),
            }
          : null
      );
      setDemoRevision((r) => r + 1);
      return;
    }
    await toggleStrategyCompletion(firebaseUser.uid, selectedAttempt.attemptId, strategyId, completed);
    setSelectedAttempt((prev) =>
      prev
        ? {
            ...prev,
            strategies: prev.strategies.map((s) =>
              s.strategyId === strategyId ? { ...s, completed } : s
            ),
          }
        : null
    );
    void refreshAttemptsAndActivity();
  };

  const handleConfirmMistake = async (mistakeId: string) => {
    if (!firebaseUser || !selectedAttempt) return;
    if (isDemoAttemptId(selectedAttempt.attemptId)) {
      confirmDemoMistake(selectedAttempt.attemptId, mistakeId);
      setSelectedAttempt((prev) =>
        prev
          ? {
              ...prev,
              mistakes: prev.mistakes.map((m) =>
                m.mistakeId === mistakeId ? { ...m, needsConfirmation: false } : m
              ),
            }
          : null
      );
      setDemoRevision((r) => r + 1);
      return;
    }
    await confirmMistakeItem(firebaseUser.uid, selectedAttempt.attemptId, mistakeId);
    setSelectedAttempt((prev) =>
      prev
        ? {
            ...prev,
            mistakes: prev.mistakes.map((m) =>
              m.mistakeId === mistakeId ? { ...m, needsConfirmation: false } : m
            ),
          }
        : null
    );
  };

  const handleDeleteAttempt = async (attemptId: string) => {
    if (!firebaseUser) return;
    if (isDemoAttemptId(attemptId)) {
      setHiddenDemoIds((prev) => new Set(prev).add(attemptId));
      if (selectedAttempt?.attemptId === attemptId) setSelectedAttempt(null);
      if (radioAttemptId === attemptId) {
        setRadioAttemptId('');
        setRadioHydratedAttempt(null);
      }
      return;
    }
    await deleteExamAttempt(firebaseUser.uid, attemptId);
    if (selectedAttempt?.attemptId === attemptId) {
      setSelectedAttempt(null);
    }
    if (radioAttemptId === attemptId) {
      setRadioAttemptId('');
      setRadioHydratedAttempt(null);
    }
    await refreshAttemptsAndActivity();
  };

  // Boot loading gate
  if (authLoading || (isAuthenticatedAndVerified && profileLoading)) {
    return (
      <div className="min-h-screen bg-[#081020] text-[#E6EBF5] flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="w-7 h-7 text-[#3B82F6] animate-spin" />
          <div className="font-display text-sm tracking-wider text-[#94A3B8]">
            INITIALISING PIT WALL…
          </div>
        </div>
      </div>
    );
  }

  // Unauthenticated or unverified flow (Screens 1, 2, 3)
  if (!isAuthenticatedAndVerified) {
    if (firebaseUser && !firebaseUser.emailVerified) {
      return <AuthScreen onBackToWelcome={() => setPublicScreen('welcome')} />;
    }
    if (publicScreen === 'welcome') {
      return (
        <WelcomeScreen
          onStartOnboarding={() => setPublicScreen('onboarding')}
          onGoToAuth={() => setPublicScreen('auth')}
        />
      );
    }
    if (publicScreen === 'onboarding') {
      return (
        <OnboardingScreen
          onComplete={() => setPublicScreen('auth')}
          onSkip={() => setPublicScreen('auth')}
        />
      );
    }
    return <AuthScreen onBackToWelcome={() => setPublicScreen('welcome')} />;
  }

  // First-time Student Profile Setup (Screen 4)
  if (!profile) {
    return (
      <ProfileSetupScreen
        onSaved={() => {
          setRoute('dashboard');
          void reloadProfile();
        }}
      />
    );
  }

  const pageMeta: Record<AppRoute, { title: string; subtitle: string }> = {
    welcome: { title: 'Pit Wall', subtitle: '' },
    onboarding: { title: 'Briefing', subtitle: '' },
    auth: { title: 'Authentication', subtitle: '' },
    profile_setup: { title: 'Student Profile', subtitle: '' },
    dashboard: {
      title: 'Race Control',
      subtitle: 'F1 Steering Wheel Cockpit · Live Telemetry',
    },
    exam_setup: {
      title: 'Prepare Your Lap',
      subtitle: 'Exam setup & input mode',
    },
    exam_upload: {
      title: draftInputMode === 'manual' ? 'Manual Marks Entry' : 'Upload Exam Papers',
      subtitle: draftMetadata ? `${draftMetadata.examName} · Max ${draftMetadata.maximumMarks}` : '',
    },
    live_analysis: {
      title: 'Live AI Analysis',
      subtitle: 'Server-side extraction & mark reconciliation',
    },
    debrief_overview: {
      title: 'Race Debrief',
      subtitle: selectedAttempt ? `${selectedAttempt.subject} · ${selectedAttempt.examDate}` : '',
    },
    debrief_mistakes: {
      title: 'Mistake Analysis',
      subtitle: 'Evidence-backed diagnosis & fixes',
    },
    debrief_strategy: {
      title: 'Pit-Stop Strategy',
      subtitle: 'BOX! BOX! BOX! · Interactive drill sequence',
    },
    debrief_radio: {
      title: 'Engineer’s Radio',
      subtitle: selectedAttempt
        ? `Live Race Engineer · ${selectedAttempt.examName}`
        : 'Live Race Engineer',
    },
    engineers_radio: {
      title: 'Engineer’s Radio',
      subtitle: 'Live AI Race Engineer · Q&A & drills',
    },
    history: {
      title: 'Race History',
      subtitle: 'Saved laps & debrief archive',
    },
    progress: {
      title: 'Progress & Telemetry',
      subtitle: '3D Aero Bay · Trends & recurring flags',
    },
    settings: {
      title: 'Profile & Settings',
      subtitle: 'Student profile, audio & privacy controls',
    },
  };

  return (
    <AppShell
      activeRoute={route}
      onNavigate={(nextRoute) => {
        setRoute(nextRoute);
      }}
      profile={profile}
      userEmail={firebaseUser?.email ?? null}
      pageTitle={pageMeta[route].title}
      pageSubtitle={pageMeta[route].subtitle}
      headerAction={
        <button
          type="button"
          onClick={handleToggleDemoMode}
          title={
            demoMode
              ? 'Demo Telemetry ON: 12 subjects & verified scores active for demo. Click to show only uploaded papers.'
              : 'Demo Telemetry OFF: Showing only uploaded papers. Click to enable 12-subject demo telemetry.'
          }
          className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-mono-tabular font-semibold transition-colors ${
            demoMode
              ? 'bg-[#102A56] border-[#00A9A5]/60 text-[#22D3EE] hover:bg-[#16366C]'
              : 'bg-[#0E1A30] border-[#1E3254] text-[#94A3B8] hover:text-white'
          }`}
        >
          <Database className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Demo Data:</span>
          <span className={demoMode ? 'text-[#F9C846]' : 'text-[#64748B]'}>
            {demoMode ? 'ON' : 'OFF'}
          </span>
        </button>
      }
    >
      {route === 'dashboard' && (
        <DashboardScreen
          profile={profile}
          attempts={effectiveAttempts}
          dailyActivity={effectiveDailyActivity}
          loadingAttempts={loadingAttempts}
          onNavigate={setRoute}
          onOpenAttempt={(id, tab) => void openAttempt(id, tab)}
        />
      )}

      {route === 'exam_setup' && (
        <ExamSetupScreen
          profile={profile}
          initialMetadata={draftMetadata}
          initialInputMode={draftInputMode}
          onOpenDemoForSubject={(subject) => {
            if (!demoMode) {
              setDemoMode(true);
              setStoredDemoMode(true);
            }
            void openAttempt(getDemoAttemptIdForSubject(subject), 'overview');
          }}
          onContinue={(meta, mode) => {
            setDraftMetadata(meta);
            setDraftInputMode(mode);
            setRoute('exam_upload');
          }}
        />
      )}

      {route === 'exam_upload' && draftMetadata && (
        <PaperUploadOrManualScreen
          metadata={draftMetadata}
          inputMode={draftInputMode}
          onBack={() => setRoute('exam_setup')}
          onJobStarted={(job) => {
            sessionStorage.setItem(ACTIVE_JOB_STORAGE_KEY, job.jobId);
            setActiveJob(job);
            setRoute('live_analysis');
          }}
        />
      )}

      {route === 'live_analysis' && activeJob && (
        <LiveAnalysisScreen
          initialJob={activeJob}
          onPersistAndOpenReport={handlePersistAndOpenReport}
          onBackToUpload={() => {
            sessionStorage.removeItem(ACTIVE_JOB_STORAGE_KEY);
            setActiveJob(null);
            setRoute(draftMetadata ? 'exam_upload' : 'exam_setup');
          }}
        />
      )}

      {(route === 'debrief_overview' ||
        route === 'debrief_mistakes' ||
        route === 'debrief_strategy' ||
        route === 'debrief_radio') &&
        (loadingDebrief ? (
          <div className="py-16 flex flex-col items-center justify-center gap-3">
            <Loader2 className="w-7 h-7 text-[#3B82F6] animate-spin" />
            <div className="text-xs font-mono-tabular text-[#94A3B8]">
              Loading hydrated debrief from Firestore…
            </div>
          </div>
        ) : selectedAttempt && firebaseUser ? (
          <DebriefWorkspace
            attempt={selectedAttempt}
            recentAttempts={effectiveAttempts}
            userUid={firebaseUser.uid}
            profile={profile}
            activeTab={debriefTab}
            onChangeTab={(tab) => {
              setDebriefTab(tab);
              setRoute(
                tab === 'mistakes'
                  ? 'debrief_mistakes'
                  : tab === 'strategy'
                  ? 'debrief_strategy'
                  : tab === 'radio'
                  ? 'debrief_radio'
                  : 'debrief_overview'
              );
            }}
            onToggleStrategy={handleToggleStrategy}
            onConfirmMistake={handleConfirmMistake}
            onBackToHistory={() => setRoute('history')}
          />
        ) : (
          <div className="p-8 rounded-xl bg-[#0E1A30] border border-[#1E3254] text-center space-y-3">
            <p className="text-sm text-white">No debrief selected.</p>
            <button
              type="button"
              onClick={() => setRoute('history')}
              className="px-4 py-2 rounded-lg bg-[#2D68BA] text-white text-xs font-semibold"
            >
              Open Race History
            </button>
          </div>
        ))}

      {route === 'engineers_radio' && firebaseUser && (
        <div className="space-y-4">
          {effectiveAttempts.length > 0 && (
            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-white">Grounded Examination Report</div>
                <div className="text-xs text-[#94A3B8]">
                  Select any saved or demo subject report for Engineer’s Radio to inspect in detail.
                </div>
              </div>
              <select
                aria-label="Select examination report for Engineer's Radio context"
                value={radioAttemptId}
                onChange={(e) => {
                  const val = e.target.value;
                  setRadioAttemptId(val);
                  if (!val) {
                    setRadioHydratedAttempt(null);
                  }
                }}
                className="px-3.5 py-2 rounded-lg bg-[#081020] border border-[#1E3254] text-xs sm:text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              >
                <option value="">All Saved History Summary (No single paper open)</option>
                {effectiveAttempts.map((a) => (
                  <option key={a.attemptId} value={a.attemptId}>
                    {a.examName} ({a.subject} · {a.examDate})
                  </option>
                ))}
              </select>
            </div>
          )}

          {loadingRadioAttempt ? (
            <div className="py-12 flex flex-col items-center justify-center gap-2">
              <Loader2 className="w-6 h-6 text-[#3B82F6] animate-spin" />
              <span className="text-xs text-[#94A3B8]">Loading verified report telemetry…</span>
            </div>
          ) : (
            <EngineersRadioChat
              userUid={firebaseUser.uid}
              profile={profile}
              activeAttempt={radioAttemptId ? radioHydratedAttempt : null}
              recentAttempts={effectiveAttempts}
            />
          )}
        </div>
      )}

      {route === 'history' && (
        <HistoryScreen
          attempts={effectiveAttempts}
          loading={loadingAttempts}
          onOpenAttempt={(id) => void openAttempt(id, 'overview')}
          onDeleteAttempt={handleDeleteAttempt}
          onNewExam={() => setRoute('exam_setup')}
        />
      )}

      {route === 'progress' && (
        <ProgressScreen
          profile={profile}
          attempts={effectiveAttempts}
          mistakesByAttempt={effectiveMistakesByAttempt}
          strategiesByAttempt={effectiveStrategiesByAttempt}
          dailyActivity={effectiveDailyActivity}
          loadingDetails={loadingProgressDetails}
          onNewExam={() => setRoute('exam_setup')}
        />
      )}

      {route === 'settings' && (
        <SettingsAndDiagnosticsScreen
          attempts={attempts}
          onDataCleared={() => {
            setAttempts([]);
            setDailyActivity([]);
            setSelectedAttempt(null);
            setRadioAttemptId('');
            setRadioHydratedAttempt(null);
            void reloadProfile();
          }}
        />
      )}
    </AppShell>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <SoundProvider>
          <PitWallAppContent />
        </SoundProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
