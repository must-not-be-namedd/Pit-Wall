import React, { Suspense, useState } from 'react';
import {
  ArrowRight,
  Box,
  ChevronRight,
  FilePlus2,
  History,
  Radio,
  TrendingUp,
  Wrench,
} from 'lucide-react';
import { ensureAttemptSummary } from '../../shared/reconciliation';
import type { DailyActivityRecord, SavedExamAttempt, UserProfile } from '../../shared/types';
import type { AppRoute } from '../components/AppShell';
import { AnimatedTelemetryValue, CircuitTrackTelemetrySvg } from '../components/MotorsportMotifs';

const LazyPitWall3DStage = React.lazy(() => import('../components/PitWall3DStage'));

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good Morning';
  if (hour < 17) return 'Good Afternoon';
  return 'Good Evening';
}

export function DashboardScreen({
  profile,
  attempts,
  dailyActivity,
  loadingAttempts,
  onNavigate,
  onOpenAttempt,
}: {
  profile: UserProfile | null;
  attempts: SavedExamAttempt[];
  dailyActivity: DailyActivityRecord[];
  loadingAttempts: boolean;
  onNavigate: (route: AppRoute) => void;
  onOpenAttempt: (attemptId: string, tab?: 'overview' | 'mistakes' | 'strategy' | 'radio') => void;
}) {
  const [showBay3D, setShowBay3D] = useState(true);
  const firstName = (profile?.displayName || 'Driver').split(' ')[0];
  const recentAttempts = attempts.slice(0, 4);
  const latestAttempt = attempts[0] ?? null;

  const totalAnalyses = attempts.length;
  const scoredAttempts = attempts.filter((a) => ensureAttemptSummary(a).percentage !== null);
  const avgPct =
    scoredAttempts.length > 0
      ? Math.round(
          (scoredAttempts.reduce((acc, a) => acc + (ensureAttemptSummary(a).percentage ?? 0), 0) /
            scoredAttempts.length) *
            10
        ) / 10
      : null;
  const activeDays = dailyActivity.filter(
    (d) => d.analysisCount > 0 || d.strategiesCompletedCount > 0
  ).length;

  const telemetryAccent =
    avgPct === null ? '#00A9A5' : avgPct >= 80 ? '#00A9A5' : avgPct >= 60 ? '#3B82F6' : '#F9C846';

  return (
    <div className="space-y-8">
      {/* Hero Banner + Optional 3D Pit-Bay Stage */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div
          className={`${
            showBay3D ? 'lg:col-span-7' : 'lg:col-span-12'
          } relative overflow-hidden rounded-xl bg-[#0E1A30] border border-[#1E3254] p-6 sm:p-8 flex flex-col justify-between gap-6`}
        >
          <div className="pitwall-checkered-strip absolute top-0 right-0 w-40 h-full opacity-35 pointer-events-none" />
          <div className="relative space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-mono-tabular text-[#22D3EE]">
                {profile
                  ? `${profile.classLevel} · ${profile.board}${
                      profile.goal ? ` · Target: ${profile.goal}` : ''
                    }`
                  : 'RACE CONTROL'}
              </p>
              <button
                type="button"
                onClick={() => setShowBay3D((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-[11px] text-[#94A3B8] hover:text-white transition-colors"
              >
                <Box className="w-3.5 h-3.5 text-[#22D3EE]" />
                {showBay3D ? 'Hide 3D Bay' : 'Show 3D Bay'}
              </button>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold text-white">
              {getGreeting()}, {firstName}
            </h2>
            <p className="text-sm text-[#94A3B8] max-w-xl leading-relaxed">
              {totalAnalyses === 0
                ? 'Ready for your first lap? Upload a marked answer sheet or log section marks to generate an evidence-backed debrief.'
                : `You have ${totalAnalyses} saved exam debrief${
                    totalAnalyses === 1 ? '' : 's'
                  } in your telemetry archive. Ready for your next lap or a radio check-in?`}
            </p>
          </div>

          <div className="relative flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => onNavigate('exam_setup')}
              className="inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <FilePlus2 className="w-4 h-4" />
              Analyse New Exam
            </button>
            <button
              type="button"
              onClick={() => {
                if (latestAttempt) {
                  onOpenAttempt(latestAttempt.attemptId, 'radio');
                } else {
                  onNavigate('engineers_radio');
                }
              }}
              className="inline-flex items-center justify-center gap-2 px-4 py-3 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-[#E6EBF5] text-sm font-semibold transition-colors whitespace-nowrap"
            >
              <Radio className="w-4 h-4 text-[#22D3EE]" />
              Open Engineer’s Radio
            </button>
          </div>
        </div>

        {showBay3D && (
          <div className="lg:col-span-5">
            <Suspense
              fallback={
                <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5 h-full flex items-center justify-center">
                  <CircuitTrackTelemetrySvg className="w-full h-auto max-h-52" />
                </div>
              }
            >
              <LazyPitWall3DStage
                mode="dashboard"
                statusBadge="RACE CONTROL · 3D TELEMETRY"
                subtitle="Drag to orbit · Zero occlusion"
                accentColor={telemetryAccent}
                heightClass="h-56 sm:h-60"
              />
            </Suspense>
          </div>
        )}
      </section>

      {/* 4 Command Action Cards (Matches Reference Screen 05) */}
      <section aria-label="Race Control primary actions" className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('exam_setup')}
          className="group text-left bg-[#102A56]/60 hover:bg-[#102A56] border border-[#F9C846]/50 rounded-xl p-5 space-y-3 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-[#081020] border border-[#2D68BA]/60 flex items-center justify-center">
            <FilePlus2 className="w-5 h-5 text-[#F9C846]" />
          </div>
          <div>
            <div className="font-display text-base font-semibold text-white">Analyse New Exam</div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Upload marked papers (large PDFs or photos) or log manual marks
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('history')}
          className="group text-left bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] rounded-xl p-5 space-y-3 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-[#081020] border border-[#1E3254] flex items-center justify-center">
            <History className="w-5 h-5 text-[#3B82F6]" />
          </div>
          <div>
            <div className="font-display text-base font-semibold text-white">Race History</div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Review past exam debriefs, evidence, and saved scores
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('progress')}
          className="group text-left bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] rounded-xl p-5 space-y-3 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-[#081020] border border-[#1E3254] flex items-center justify-center">
            <TrendingUp className="w-5 h-5 text-[#00A9A5]" />
          </div>
          <div>
            <div className="font-display text-base font-semibold text-white">Your Progress</div>
            <p className="text-xs text-[#94A3B8] mt-1">
              Inspect verified trends and recurring mistake patterns
            </p>
          </div>
        </button>

        <button
          type="button"
          onClick={() => {
            if (latestAttempt) {
              onOpenAttempt(latestAttempt.attemptId, 'strategy');
            } else {
              onNavigate('exam_setup');
            }
          }}
          className="group text-left bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] rounded-xl p-5 space-y-3 transition-colors"
        >
          <div className="w-10 h-10 rounded-lg bg-[#081020] border border-[#1E3254] flex items-center justify-center">
            <Wrench className="w-5 h-5 text-[#E6EBF5]" />
          </div>
          <div>
            <div className="font-display text-base font-semibold text-white">Pit-Stop Plan</div>
            <p className="text-xs text-[#94A3B8] mt-1">
              {latestAttempt
                ? `Open action plan for ${latestAttempt.subject}`
                : 'Generated from your first evaluated paper'}
            </p>
          </div>
        </button>
      </section>

      {/* Real Telemetry Summary Strip (Zero Fabricated Numbers) */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
          <div className="text-xs text-[#94A3B8]">Saved Exam Debriefs</div>
          <div className="font-display text-2xl font-bold text-white mt-1 tabular-nums">
            <AnimatedTelemetryValue value={totalAnalyses} />
          </div>
          <div className="text-xs text-[#64748B] mt-1">
            {totalAnalyses === 0 ? 'No papers evaluated yet' : 'Stored privately in Firestore'}
          </div>
        </div>
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
          <div className="text-xs text-[#94A3B8]">Verified Average Score</div>
          <div className="font-display text-2xl font-bold text-[#22D3EE] mt-1 tabular-nums">
            {avgPct !== null ? (
              <AnimatedTelemetryValue
                value={avgPct}
                decimals={Number.isInteger(avgPct) ? 0 : 1}
                suffix="%"
              />
            ) : (
              '—'
            )}
          </div>
          <div className="text-xs text-[#64748B] mt-1">
            {scoredAttempts.length > 0
              ? `Across ${scoredAttempts.length} scored attempt${scoredAttempts.length === 1 ? '' : 's'}`
              : 'Requires at least 1 scored attempt'}
          </div>
        </div>
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
          <div className="text-xs text-[#94A3B8]">Meaningful Study Days</div>
          <div className="font-display text-2xl font-bold text-[#F9C846] mt-1 tabular-nums">
            <AnimatedTelemetryValue value={activeDays} />
          </div>
          <div className="text-xs text-[#64748B] mt-1">
            Counted from completed analyses & Pit-Stop drills
          </div>
        </div>
      </section>

      {/* Recent Saved Attempts */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-[#1E3254] flex items-center justify-between">
          <div>
            <h3 className="font-display text-base font-semibold text-white">Recent Saved Attempts</h3>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Select any completed debrief to inspect marks, evidence, strategy, or Engineer’s Radio Q&A
            </p>
          </div>
          {attempts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#3B82F6] hover:text-white transition-colors"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {loadingAttempts ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3].map((i) => (
              <div key={i} className="h-12 rounded-lg bg-[#081020] animate-pulse" />
            ))}
          </div>
        ) : recentAttempts.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-[#E6EBF5] font-medium">No saved examinations yet</p>
            <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
              Pit Wall never displays sample or fabricated records as your history. Start your first examination evaluation to populate your real Race Control telemetry.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('exam_setup')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
              Start First Exam Analysis
            </button>
          </div>
        ) : (
          <div className="divide-y divide-[#1E3254]">
            {recentAttempts.map((att) => {
              const summary = ensureAttemptSummary(att);
              return (
                <button
                  key={att.attemptId}
                  type="button"
                  onClick={() => onOpenAttempt(att.attemptId, 'overview')}
                  className="w-full px-6 py-4 flex items-center justify-between gap-4 hover:bg-[#12213C] transition-colors text-left"
                >
                  <div className="min-w-0">
                    <div className="text-sm font-semibold text-white truncate">{att.examName}</div>
                    <div className="text-xs text-[#94A3B8] mt-0.5 flex flex-wrap items-center gap-2">
                      <span>{att.subject}</span>
                      <span aria-hidden="true">·</span>
                      <span>{att.examType}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-tabular">{att.examDate}</span>
                      <span aria-hidden="true">·</span>
                      <span>{att.inputMode === 'manual' ? 'Manual Entry' : 'Paper Upload'}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-5 shrink-0">
                    <div className="text-right">
                      <div className="font-mono-tabular text-sm font-semibold text-[#E6EBF5]">
                        {summary.marksObtained !== null
                          ? `${summary.marksObtained} / ${summary.maximumMarks}`
                          : `Unknown / ${summary.maximumMarks}`}
                      </div>
                      <div className="font-mono-tabular text-xs text-[#F9C846]">
                        {summary.percentage !== null ? `${summary.percentage}%` : 'Needs verification'}
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-[#64748B]" />
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
