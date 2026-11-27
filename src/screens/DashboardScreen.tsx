import React from 'react';
import { ArrowRight, ChevronRight, FilePlus2 } from 'lucide-react';
import { ensureAttemptSummary } from '../../shared/reconciliation';
import type { DailyActivityRecord, SavedExamAttempt, UserProfile } from '../../shared/types';
import type { AppRoute } from '../components/AppShell';
import { SteeringWheelDashboard } from '../components/SteeringWheelDashboard';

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

  return (
    <div className="space-y-7">
      {/* F1 Steering Wheel Control Panel (Exact functional mapping in Pit Wall restrained palette) */}
      <SteeringWheelDashboard
        greeting={getGreeting()}
        firstName={firstName}
        profile={profile}
        totalAnalyses={totalAnalyses}
        avgPct={avgPct}
        scoredCount={scoredAttempts.length}
        activeDays={activeDays}
        latestAttempt={latestAttempt}
        onNavigate={onNavigate}
        onOpenAttempt={onOpenAttempt}
      />

      {/* Compact Graphical Recent Laps Strip */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-2xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#1E3254] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="w-2 h-2 rounded-full bg-[#3B82F6]" />
            <h3 className="font-display text-sm font-bold tracking-wide text-white">RECENT LAPS</h3>
            <span className="font-mono-tabular text-[11px] text-[#64748B]">
              ({totalAnalyses})
            </span>
          </div>
          {attempts.length > 0 && (
            <button
              type="button"
              onClick={() => onNavigate('history')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#22D3EE] hover:text-white transition-colors"
            >
              All History
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {loadingAttempts ? (
          <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {[1, 2].map((i) => (
              <div key={i} className="h-20 rounded-xl bg-[#081020] animate-pulse" />
            ))}
          </div>
        ) : recentAttempts.length === 0 ? (
          <div className="p-8 text-center space-y-3">
            <p className="font-display text-sm font-semibold text-white">NO LAPS RECORDED YET</p>
            <p className="text-xs text-[#94A3B8] max-w-sm mx-auto">
              Hit <strong className="text-[#F9C846]">Analyse New Exam</strong> on the wheel to upload your first paper.
            </p>
            <button
              type="button"
              onClick={() => onNavigate('exam_setup')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
              Start Lap 1
            </button>
          </div>
        ) : (
          <div className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3">
            {recentAttempts.map((att) => {
              const summary = ensureAttemptSummary(att);
              const pct = summary.percentage;
              const barColor =
                pct === null
                  ? 'bg-[#475569]'
                  : pct >= 80
                  ? 'bg-[#00A9A5]'
                  : pct >= 60
                  ? 'bg-[#3B82F6]'
                  : 'bg-[#F9C846]';

              return (
                <button
                  key={att.attemptId}
                  type="button"
                  onClick={() => onOpenAttempt(att.attemptId, 'overview')}
                  className="group rounded-xl bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] hover:border-[#2D68BA] p-4 text-left space-y-2.5 transition-colors"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white group-hover:text-[#22D3EE] transition-colors truncate">
                        {att.examName}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] font-mono-tabular text-[#94A3B8]">
                        <span className="px-1.5 py-0.5 rounded bg-[#0E1A30] border border-[#1E3254] text-[#CBD5E1]">
                          {att.subject}
                        </span>
                        <span>{att.examDate}</span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right font-mono-tabular">
                        <div className="text-sm font-bold text-[#F9C846]">
                          {pct !== null ? `${pct}%` : '—'}
                        </div>
                        <div className="text-[11px] text-[#94A3B8]">
                          {summary.marksObtained !== null
                            ? `${summary.marksObtained}/${summary.maximumMarks}`
                            : `?/${summary.maximumMarks}`}
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-[#64748B] group-hover:text-white" />
                    </div>
                  </div>

                  {/* Graphical mini lap telemetry bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#0E1A30] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${pct !== null ? Math.max(4, pct) : 0}%` }}
                    />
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
