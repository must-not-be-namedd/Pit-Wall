import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  FilePlus2,
  Info,
  TrendingUp,
} from 'lucide-react';
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { computeProgressAnalytics, ensureAttemptSummary } from '../../shared/reconciliation';
import type {
  DailyActivityRecord,
  ExamMistakeRecord,
  PitStopStrategyRecord,
  SavedExamAttempt,
} from '../../shared/types';

export function ProgressScreen({
  attempts,
  mistakesByAttempt,
  strategiesByAttempt,
  dailyActivity,
  loadingDetails,
  onNewExam,
}: {
  attempts: SavedExamAttempt[];
  mistakesByAttempt: Record<string, ExamMistakeRecord[]>;
  strategiesByAttempt: Record<string, PitStopStrategyRecord[]>;
  dailyActivity: DailyActivityRecord[];
  loadingDetails: boolean;
  onNewExam: () => void;
}) {
  const subjects = useMemo(() => {
    const unique = Array.from(new Set(attempts.map((a) => a.subject))).sort();
    return ['All Subjects', ...unique];
  }, [attempts]);

  const [selectedSubject, setSelectedSubject] = useState('All Subjects');

  const analytics = useMemo(
    () =>
      computeProgressAnalytics({
        subject: selectedSubject,
        attempts,
        mistakesByAttempt,
        strategiesByAttempt,
      }),
    [selectedSubject, attempts, mistakesByAttempt, strategiesByAttempt]
  );

  const chartData = analytics.trendPoints.filter((p) => p.percentage !== null);

  return (
    <div className="space-y-6">
      {/* Header Controls & Honest Attempt Count Disclosure */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-xl font-bold text-white">Your Progress & Telemetry</h2>
          <p className="text-xs text-[#94A3B8] mt-1">{analytics.dataDisclosure}</p>
        </div>

        <select
          aria-label="Filter progress by subject"
          value={selectedSubject}
          onChange={(e) => setSelectedSubject(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
        >
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {analytics.totalAttempts === 0 ? (
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-10 text-center space-y-3">
          <TrendingUp className="w-7 h-7 text-[#3B82F6] mx-auto" />
          <p className="text-sm font-medium text-white">No saved attempts to plot yet</p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            Pit Wall never displays simulated charts or synthetic streaks. Complete at least one exam evaluation to see your real score baseline, and two or more to unlock improvement trends and recurring mistake detection.
          </p>
          <button
            type="button"
            onClick={onNewExam}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold"
          >
            <FilePlus2 className="w-4 h-4" />
            Start Exam Evaluation
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Row */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
              <div className="text-xs text-[#94A3B8]">Attempts Analysed</div>
              <div className="font-display text-2xl font-bold text-white mt-1 tabular-nums">
                {analytics.totalAttempts}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {analytics.scoredAttemptsCount} with verified % score
              </div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
              <div className="text-xs text-[#94A3B8]">Average Percentage</div>
              <div className="font-display text-2xl font-bold text-[#22D3EE] mt-1 tabular-nums">
                {analytics.averagePercentage !== null ? `${analytics.averagePercentage}%` : '—'}
              </div>
              <div className="text-xs text-[#64748B] mt-1">Verified attempts only</div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
              <div className="text-xs text-[#94A3B8]">Net Improvement</div>
              <div
                className={`font-display text-2xl font-bold mt-1 tabular-nums ${
                  analytics.improvementDelta === null
                    ? 'text-[#64748B]'
                    : analytics.improvementDelta >= 0
                    ? 'text-[#00A9A5]'
                    : 'text-[#F9C846]'
                }`}
              >
                {analytics.improvementDelta !== null
                  ? `${analytics.improvementDelta >= 0 ? '+' : ''}${analytics.improvementDelta}%`
                  : 'Need 2+'}
              </div>
              <div className="text-xs text-[#64748B] mt-1">First vs latest scored attempt</div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5">
              <div className="text-xs text-[#94A3B8]">Pit-Stop Execution</div>
              <div className="font-display text-2xl font-bold text-[#F9C846] mt-1 tabular-nums">
                {analytics.strategyCompletionRate.total > 0
                  ? `${analytics.strategyCompletionRate.completed}/${analytics.strategyCompletionRate.total}`
                  : '—'}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {analytics.strategyCompletionRate.percentage !== null
                  ? `${analytics.strategyCompletionRate.percentage}% drills completed`
                  : 'Complete strategies to track'}
              </div>
            </div>
          </div>

          {/* Score Trend + Recurring Mistakes Split (Matches Reference Screen 13) */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-white">Score Trend</h3>
                <span className="text-xs font-mono-tabular text-[#94A3B8]">
                  {chartData.length} scored data point{chartData.length === 1 ? '' : 's'}
                </span>
              </div>

              {chartData.length < 2 ? (
                <div className="h-56 flex flex-col items-center justify-center text-center px-4 rounded-lg bg-[#081020] border border-[#1E3254]">
                  <Info className="w-5 h-5 text-[#3B82F6] mb-2" />
                  <p className="text-sm text-[#E6EBF5]">
                    {chartData.length === 1
                      ? `Baseline recorded at ${chartData[0].percentage}% (${chartData[0].marksObtained}/${chartData[0].maximumMarks}).`
                      : 'No verified percentage scores recorded yet.'}
                  </p>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Add a second scored attempt in this subject to plot a genuine trend line.
                  </p>
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 12, right: 20, left: -12, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E3254" />
                      <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                      <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} unit="%" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0A1326',
                          borderColor: '#1E3254',
                          borderRadius: '8px',
                          color: '#E6EBF5',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="percentage"
                        name="Verified %"
                        stroke="#3B82F6"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#F9C846', stroke: '#081020', strokeWidth: 2 }}
                        activeDot={{ r: 6, fill: '#22D3EE' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>

            {/* Recurring Mistakes */}
            <section className="lg:col-span-5 bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-white">Recurring Mistakes</h3>
                {loadingDetails && <span className="text-xs text-[#94A3B8]">Syncing…</span>}
              </div>

              {analytics.recurringMistakes.length === 0 ? (
                <div className="p-5 rounded-lg bg-[#081020] border border-[#1E3254] text-xs text-[#94A3B8] leading-relaxed">
                  {analytics.totalAttempts < 2
                    ? 'Recurring patterns are only reported across 2 or more evaluated papers so isolated slips are never over-generalised.'
                    : 'No recurring mistake category has appeared repeatedly across your evaluated papers yet.'}
                </div>
              ) : (
                <ul className="space-y-3">
                  {analytics.recurringMistakes.map((rm) => (
                    <li
                      key={rm.category}
                      className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white">{rm.label}</div>
                        <div className="text-xs text-[#94A3B8] mt-0.5">
                          Across {rm.attemptCount} paper{rm.attemptCount === 1 ? '' : 's'}
                          {rm.sampleTopics.length > 0 ? ` · ${rm.sampleTopics.join(', ')}` : ''}
                        </div>
                      </div>
                      <div className="text-right font-mono-tabular shrink-0">
                        <div className="text-xs font-bold text-[#F9C846]">{rm.occurrences} times</div>
                        {rm.totalVerifiedMarksLost !== null && (
                          <div className="text-[11px] text-[#94A3B8]">
                            −{rm.totalVerifiedMarksLost} marks
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Like-for-Like Attempt Comparison with Explicit Disclosure */}
          {analytics.comparison && (
            <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <h3 className="font-display text-base font-semibold text-white">
                  Latest Attempt Comparison
                </h3>
                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-medium ${
                    analytics.comparison.comparable ? 'text-[#00A9A5]' : 'text-[#F9C846]'
                  }`}
                >
                  {analytics.comparison.comparable ? (
                    <CheckCircle2 className="w-4 h-4" />
                  ) : (
                    <AlertTriangle className="w-4 h-4" />
                  )}
                  <span>
                    {analytics.comparison.comparable ? 'Like-for-Like Match' : 'Non-Identical Format Disclosed'}
                  </span>
                </div>
              </div>
              <p className="text-xs text-[#94A3B8]">{analytics.comparison.disclosure}</p>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-sm">
                <div className="p-4 rounded-lg bg-[#081020] border border-[#1E3254]">
                  <div className="text-xs text-[#94A3B8]">Previous Attempt</div>
                  <div className="font-semibold text-white mt-1 truncate">
                    {analytics.comparison.previousAttempt.examName}
                  </div>
                  <div className="font-mono-tabular text-xs text-[#CBD5E1] mt-1">
                    {ensureAttemptSummary(analytics.comparison.previousAttempt).percentage ?? '—'}% ·{' '}
                    {analytics.comparison.previousAttempt.examDate}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-[#081020] border border-[#1E3254]">
                  <div className="text-xs text-[#94A3B8]">Latest Attempt</div>
                  <div className="font-semibold text-white mt-1 truncate">
                    {analytics.comparison.latestAttempt.examName}
                  </div>
                  <div className="font-mono-tabular text-xs text-[#22D3EE] mt-1">
                    {ensureAttemptSummary(analytics.comparison.latestAttempt).percentage ?? '—'}% ·{' '}
                    {analytics.comparison.latestAttempt.examDate}
                  </div>
                </div>
                <div className="p-4 rounded-lg bg-[#081020] border border-[#1E3254]">
                  <div className="text-xs text-[#94A3B8]">Verified Delta</div>
                  <div className="font-display text-xl font-bold text-[#F9C846] mt-1 tabular-nums">
                    {analytics.comparison.percentageDelta !== null
                      ? `${analytics.comparison.percentageDelta >= 0 ? '+' : ''}${analytics.comparison.percentageDelta}%`
                      : '—'}
                  </div>
                  <div className="text-xs text-[#64748B] mt-0.5">
                    {analytics.comparison.marksLostDelta !== null
                      ? `Marks lost change: ${analytics.comparison.marksLostDelta >= 0 ? '+' : ''}${analytics.comparison.marksLostDelta}`
                      : 'Verify marks to compute delta'}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Meaningful Daily Activity Log */}
          <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
            <div className="flex items-center gap-2.5">
              <CalendarDays className="w-5 h-5 text-[#22D3EE]" />
              <div>
                <h3 className="font-display text-base font-semibold text-white">
                  Meaningful Learning Activity
                </h3>
                <p className="text-xs text-[#94A3B8]">
                  Recorded only when you complete an exam analysis or finish a Pit-Stop strategy drill.
                </p>
              </div>
            </div>

            {dailyActivity.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No daily activity logged yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                {dailyActivity.slice(0, 9).map((day) => (
                  <div
                    key={day.activityDate}
                    className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] flex items-center justify-between text-xs"
                  >
                    <div>
                      <div className="font-mono-tabular font-semibold text-white">{day.activityDate}</div>
                      <div className="text-[#64748B] mt-0.5">{day.timezone || 'Local time'}</div>
                    </div>
                    <div className="text-right font-mono-tabular">
                      <div className="text-[#22D3EE]">{day.analysisCount} exam(s)</div>
                      <div className="text-[#F9C846]">{day.strategiesCompletedCount} drill(s)</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
