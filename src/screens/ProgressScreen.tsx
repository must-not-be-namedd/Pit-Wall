import React, { Suspense, useMemo, useState } from 'react';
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
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  computeProgressAnalytics,
  ensureAttemptSummary,
  MISTAKE_CATEGORY_LABELS,
} from '../../shared/reconciliation';
import type {
  DailyActivityRecord,
  ExamMistakeRecord,
  PitStopStrategyRecord,
  SavedExamAttempt,
  UserProfile,
} from '../../shared/types';
import { CircuitTrackTelemetrySvg } from '../components/MotorsportMotifs';
import { buildF1SubjectCallouts } from '../lib/f1SubjectPhrases';

const LazyPitWall3DStage = React.lazy(() => import('../components/PitWall3DStage'));

export function ProgressScreen({
  profile,
  attempts,
  mistakesByAttempt,
  strategiesByAttempt,
  dailyActivity,
  loadingDetails,
  onNewExam,
}: {
  profile: UserProfile | null;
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
  const [hoveredSectorIdx, setHoveredSectorIdx] = useState<number>(0);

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

  const filteredAttemptsForCar = useMemo(
    () =>
      selectedSubject === 'All Subjects'
        ? attempts
        : attempts.filter((a) => a.subject === selectedSubject),
    [attempts, selectedSubject]
  );

  const improvementSectors = useMemo(() => {
    const scored = filteredAttemptsForCar
      .map((a) => ({ attempt: a, summary: ensureAttemptSummary(a) }))
      .filter((x) => x.summary.marksObtained !== null && x.summary.maximumMarks > 0);

    const totalObtained = scored.reduce((acc, x) => acc + (x.summary.marksObtained ?? 0), 0);
    const totalMax = scored.reduce((acc, x) => acc + x.summary.maximumMarks, 0);
    const totalLost = Math.max(0, totalMax - totalObtained);

    // Aggregate lost marks & topics by mistake category across filtered attempts
    const catMap = new Map<
      string,
      { label: string; marksLost: number; occurrences: number; topics: Set<string>; fixes: string[] }
    >();
    for (const att of filteredAttemptsForCar) {
      const ms = mistakesByAttempt[att.attemptId] ?? [];
      for (const m of ms) {
        const label =
          MISTAKE_CATEGORY_LABELS[m.category as keyof typeof MISTAKE_CATEGORY_LABELS] ||
          m.category.replace(/_/g, ' ');
        const prev = catMap.get(m.category) ?? {
          label,
          marksLost: 0,
          occurrences: 0,
          topics: new Set<string>(),
          fixes: [],
        };
        prev.marksLost += m.marksLost ?? 2;
        prev.occurrences += 1;
        if (m.topic) prev.topics.add(m.topic);
        if (m.suggestedCorrection && prev.fixes.length < 2) {
          prev.fixes.push(m.suggestedCorrection);
        }
        catMap.set(m.category, prev);
      }
    }

    const palette = ['#F9C846', '#3B82F6', '#22D3EE', '#A78BFA', '#94A3B8'];
    const rankedLoss = Array.from(catMap.values())
      .sort((a, b) => b.marksLost - a.marksLost || b.occurrences - a.occurrences)
      .slice(0, 4);

    const slices: Array<{
      id: string;
      name: string;
      value: number;
      sharePct: number;
      color: string;
      kind: 'improvement' | 'mastered';
      marksImpact: string;
      topics: string[];
      advice: string;
    }> = [];

    const totalLossWeight = rankedLoss.reduce((acc, item) => acc + item.marksLost, 0);
    const effectiveMax = Math.max(1, totalMax || totalObtained + totalLossWeight);

    rankedLoss.forEach((item, idx) => {
      const weight =
        totalLost > 0 && totalLossWeight > 0
          ? Math.max(1, Math.round((item.marksLost / totalLossWeight) * totalLost))
          : item.marksLost;
      const topicsArr = Array.from(item.topics).slice(0, 3);
      slices.push({
        id: `loss_${idx}`,
        name: item.label,
        value: weight,
        sharePct: Math.max(1, Math.round((weight / effectiveMax) * 1000) / 10),
        color: palette[idx % palette.length],
        kind: 'improvement',
        marksImpact: `+${item.marksLost} marks recoverable`,
        topics: topicsArr,
        advice:
          item.fixes[0] ||
          `Tighten ${item.label.toLowerCase()} in ${topicsArr[0] || selectedSubject} to unlock faster lap gains.`,
      });
    });

    if (totalObtained > 0) {
      slices.push({
        id: 'secured_pace',
        name: 'Secured Race Pace',
        value: totalObtained,
        sharePct: Math.round((totalObtained / effectiveMax) * 1000) / 10,
        color: '#00A9A5',
        kind: 'mastered',
        marksImpact: `${totalObtained}/${totalMax} marks locked`,
        topics: Array.from(new Set(filteredAttemptsForCar.map((a) => a.subject))).slice(0, 3),
        advice: `Solid foundation secured at ${Math.round((totalObtained / effectiveMax) * 100)}%. Hold this rhythm while attacking the yellow recovery sector.`,
      });
    }

    return slices;
  }, [filteredAttemptsForCar, mistakesByAttempt, selectedSubject]);

  const activeSector =
    improvementSectors[hoveredSectorIdx] ?? improvementSectors[0] ?? null;

  const carCallouts = useMemo(
    () =>
      buildF1SubjectCallouts({
        profile,
        attempts: filteredAttemptsForCar,
        mistakesByAttempt,
      }),
    [profile, filteredAttemptsForCar, mistakesByAttempt]
  );

  const chartData = analytics.trendPoints.filter((p) => p.percentage !== null);
  const telemetryAccent =
    analytics.averagePercentage === null
      ? '#00A9A5'
      : analytics.averagePercentage >= 80
      ? '#00A9A5'
      : analytics.averagePercentage >= 60
      ? '#3B82F6'
      : '#F9C846';

  const maxRecurringCount = Math.max(
    1,
    ...analytics.recurringMistakes.map((rm) => rm.occurrences)
  );

  return (
    <div className="space-y-6">
      {/* Header Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <span className="w-2 h-2 rounded-full bg-[#22D3EE]" />
          <h2 className="font-display text-lg sm:text-xl font-bold text-white">
            TELEMETRY &amp; PROGRESS
          </h2>
          <span className="hidden sm:inline font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[#0E1A30] border border-[#1E3254] text-[#94A3B8]">
            {analytics.totalAttempts} LAP{analytics.totalAttempts === 1 ? '' : 'S'}
          </span>
        </div>

        <select
          aria-label="Filter progress by subject"
          value={selectedSubject}
          onChange={(e) => setSelectedSubject(e.target.value)}
          className="px-3.5 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-xs sm:text-sm text-white focus:border-[#3B82F6] focus:outline-none"
        >
          {subjects.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </div>

      {/* 3D F1 Telemetry Car + Dynamic F1 × Subject Callout Phrases */}
      <section aria-label="3D Race Car Subject Telemetry">
        <Suspense
          fallback={
            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-6 flex items-center justify-center">
              <CircuitTrackTelemetrySvg className="w-full h-auto max-h-56" />
            </div>
          }
        >
          <LazyPitWall3DStage
            mode="progress"
            statusBadge={
              attempts.length > 0
                ? `AERO TELEMETRY · ${selectedSubject.toUpperCase()}`
                : 'AERO TELEMETRY · GRID BRIEF'
            }
            subtitle={
              attempts.length > 0
                ? 'Hover or click any sector callout to focus car zone · Powered by your exam history'
                : 'Hover or click any sector callout · Complete Lap 1 to populate personal telemetry'
            }
            accentColor={telemetryAccent}
            heightClass="h-64 sm:h-72"
            callouts={carCallouts}
          />
        </Suspense>
      </section>

      {analytics.totalAttempts === 0 ? (
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-8 text-center space-y-3">
          <TrendingUp className="w-7 h-7 text-[#22D3EE] mx-auto" />
          <p className="font-display text-sm font-bold text-white">READY FOR LAP 1</p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            Upload your first exam to unlock real score curves, verified deltas &amp; mistake heatbars.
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
          {/* Compact Graphical KPI Gauges */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 space-y-2">
              <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">Laps Logged</div>
              <div className="font-display text-2xl font-bold text-white tabular-nums">
                {analytics.totalAttempts}
              </div>
              <div className="h-1 rounded-full bg-[#081020] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#3B82F6]"
                  style={{ width: `${Math.min(100, analytics.totalAttempts * 20)}%` }}
                />
              </div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 space-y-2">
              <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">Avg Pace</div>
              <div className="font-display text-2xl font-bold text-[#22D3EE] tabular-nums">
                {analytics.averagePercentage !== null ? `${analytics.averagePercentage}%` : '—'}
              </div>
              <div className="h-1 rounded-full bg-[#081020] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#22D3EE]"
                  style={{ width: `${analytics.averagePercentage ?? 0}%` }}
                />
              </div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 space-y-2">
              <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">Lap Delta</div>
              <div
                className={`font-display text-2xl font-bold tabular-nums ${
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
              <div className="text-[10px] font-mono-tabular text-[#64748B]">1st vs latest</div>
            </div>

            <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 space-y-2">
              <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">Pit Drills</div>
              <div className="font-display text-2xl font-bold text-[#F9C846] tabular-nums">
                {analytics.strategyCompletionRate.total > 0
                  ? `${analytics.strategyCompletionRate.completed}/${analytics.strategyCompletionRate.total}`
                  : '—'}
              </div>
              <div className="h-1 rounded-full bg-[#081020] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#F9C846]"
                  style={{ width: `${analytics.strategyCompletionRate.percentage ?? 0}%` }}
                />
              </div>
            </div>
          </div>

          {/* Score Trend + Graphical Recurring Mistakes Split */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <section className="lg:col-span-7 bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold tracking-wide text-white">SCORE TELEMETRY</h3>
                <span className="text-[11px] font-mono-tabular text-[#94A3B8]">
                  {chartData.length} SCORED
                </span>
              </div>

              {chartData.length < 2 ? (
                <div className="h-52 flex flex-col items-center justify-center text-center px-4 rounded-xl bg-[#081020] border border-[#1E3254]">
                  <Info className="w-5 h-5 text-[#22D3EE] mb-2" />
                  <p className="text-sm font-semibold text-white">
                    {chartData.length === 1
                      ? `Baseline: ${chartData[0].percentage}% (${chartData[0].marksObtained}/${chartData[0].maximumMarks})`
                      : 'No verified % score yet'}
                  </p>
                  <p className="text-xs text-[#94A3B8] mt-1">
                    Log a 2nd scored lap to plot your real telemetry curve.
                  </p>
                </div>
              ) : (
                <div className="h-56 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 10, right: 18, left: -14, bottom: 4 }}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E3254" />
                      <XAxis dataKey="label" stroke="#94A3B8" fontSize={11} />
                      <YAxis domain={[0, 100]} stroke="#94A3B8" fontSize={11} unit="%" />
                      <Tooltip
                        contentStyle={{
                          backgroundColor: '#0A1326',
                          borderColor: '#1E3254',
                          borderRadius: '10px',
                          color: '#E6EBF5',
                          fontSize: '12px',
                        }}
                      />
                      <Line
                        type="monotone"
                        dataKey="percentage"
                        name="Verified %"
                        stroke="#22D3EE"
                        strokeWidth={2.5}
                        dot={{ r: 4, fill: '#F9C846', stroke: '#081020', strokeWidth: 2 }}
                        activeDot={{ r: 6, fill: '#22D3EE' }}
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}

              {/* Interactive Improvement Sector Pie Chart (Fills space below Score Trend) */}
              {improvementSectors.length > 0 && (
                <div className="pt-4 border-t border-[#1E3254] space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#F9C846]" />
                      <h4 className="font-display text-xs font-bold tracking-wider text-white">
                        IMPROVEMENT SECTOR BREAKDOWN
                      </h4>
                    </div>
                    <span className="font-mono-tabular text-[10px] text-[#94A3B8]">
                      HOVER ANY SECTOR FOR PREVIEW
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-4 items-center">
                    <div className="sm:col-span-5 h-48 relative">
                      <ResponsiveContainer width="100%" height="100%">
                        <PieChart>
                          <Pie
                            data={improvementSectors}
                            dataKey="value"
                            nameKey="name"
                            cx="50%"
                            cy="50%"
                            innerRadius={44}
                            outerRadius={74}
                            paddingAngle={3}
                            stroke="#081020"
                            strokeWidth={2}
                            onMouseEnter={(_, index) => setHoveredSectorIdx(index)}
                            onClick={(_, index) => setHoveredSectorIdx(index)}
                          >
                            {improvementSectors.map((entry, idx) => (
                              <Cell
                                key={entry.id}
                                fill={entry.color}
                                fillOpacity={activeSector?.id === entry.id ? 1 : 0.72}
                                style={{ cursor: 'pointer', outline: 'none' }}
                              />
                            ))}
                          </Pie>
                          <Tooltip
                            formatter={(val: unknown, name: unknown) => [
                              `${val} pts`,
                              String(name),
                            ]}
                            contentStyle={{
                              backgroundColor: '#070E1C',
                              borderColor: '#2D68BA',
                              borderRadius: '10px',
                              color: '#E6EBF5',
                              fontSize: '11px',
                            }}
                          />
                        </PieChart>
                      </ResponsiveContainer>
                      {/* Center Donut Readout */}
                      {activeSector && (
                        <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center px-4">
                          <span
                            className="font-display text-base font-bold tabular-nums leading-none"
                            style={{ color: activeSector.color }}
                          >
                            {activeSector.sharePct}%
                          </span>
                          <span className="font-mono-tabular text-[9px] text-[#94A3B8] mt-1 uppercase">
                            {activeSector.kind === 'mastered' ? 'SECURED' : 'GAIN ZONE'}
                          </span>
                        </div>
                      )}
                    </div>

                    {/* Live Hovered Sector Improvement Preview Panel */}
                    {activeSector && (
                      <div className="sm:col-span-7 rounded-xl bg-[#081020] border border-[#1E3254] p-4 space-y-2.5">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{ backgroundColor: activeSector.color }}
                            />
                            <span className="font-display text-xs sm:text-sm font-bold text-white truncate">
                              {activeSector.name}
                            </span>
                          </div>
                          <span
                            className="font-mono-tabular text-[11px] font-bold shrink-0"
                            style={{ color: activeSector.color }}
                          >
                            {activeSector.marksImpact}
                          </span>
                        </div>

                        <p className="text-xs text-[#CBD5E1] leading-relaxed">
                          {activeSector.advice}
                        </p>

                        {activeSector.topics.length > 0 && (
                          <div className="flex flex-wrap gap-1.5 pt-1">
                            {activeSector.topics.map((t) => (
                              <span
                                key={t}
                                className="px-2 py-0.5 rounded-full bg-[#0E1A30] border border-[#1E3254] font-mono-tabular text-[10px] text-[#22D3EE]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Interactive Sector Selector Legend */}
                        <div className="pt-2 border-t border-[#1E3254] flex flex-wrap gap-1.5">
                          {improvementSectors.map((sec, idx) => (
                            <button
                              key={sec.id}
                              type="button"
                              onMouseEnter={() => setHoveredSectorIdx(idx)}
                              onClick={() => setHoveredSectorIdx(idx)}
                              className={`inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-[10px] font-mono-tabular border transition-colors ${
                                activeSector.id === sec.id
                                  ? 'bg-[#102A56] border-[#2D68BA] text-white'
                                  : 'bg-[#0A1326] border-[#1E3254] text-[#94A3B8] hover:text-white'
                              }`}
                            >
                              <span
                                className="w-1.5 h-1.5 rounded-full"
                                style={{ backgroundColor: sec.color }}
                              />
                              <span className="truncate max-w-[110px]">{sec.name}</span>
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Graphical Recurring Mistakes Heatbars */}
            <section className="lg:col-span-5 bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  MISTAKE HEATMAP
                </h3>
                {loadingDetails && <span className="text-[11px] font-mono-tabular text-[#22D3EE]">SYNCING…</span>}
              </div>

              {analytics.recurringMistakes.length === 0 ? (
                <div className="p-5 rounded-xl bg-[#081020] border border-[#1E3254] text-xs text-[#94A3B8]">
                  {analytics.totalAttempts < 2
                    ? 'Patterns unlock across 2+ evaluated papers.'
                    : 'No recurring mistake category detected across papers.'}
                </div>
              ) : (
                <ul className="space-y-3">
                  {analytics.recurringMistakes.map((rm) => {
                    const barPct = Math.max(12, Math.round((rm.occurrences / maxRecurringCount) * 100));
                    return (
                      <li
                        key={rm.category}
                        className="p-3 rounded-xl bg-[#081020] border border-[#1E3254] space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-white truncate">{rm.label}</span>
                          <span className="font-mono-tabular text-[11px] font-bold text-[#F9C846] shrink-0">
                            {rm.occurrences}×
                            {rm.totalVerifiedMarksLost !== null ? ` · −${rm.totalVerifiedMarksLost}M` : ''}
                          </span>
                        </div>
                        <div className="h-1.5 rounded-full bg-[#0E1A30] overflow-hidden">
                          <div className="h-full rounded-full bg-[#F9C846]" style={{ width: `${barPct}%` }} />
                        </div>
                        {rm.sampleTopics.length > 0 && (
                          <div className="flex flex-wrap gap-1">
                            {rm.sampleTopics.slice(0, 3).map((t) => (
                              <span
                                key={t}
                                className="px-1.5 py-0.5 rounded bg-[#0E1A30] border border-[#1E3254] text-[10px] font-mono-tabular text-[#94A3B8]"
                              >
                                {t}
                              </span>
                            ))}
                          </div>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </div>

          {/* Compact Like-for-Like Delta Strip */}
          {analytics.comparison && (
            <section className="bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  HEAD-TO-HEAD LAP DELTA
                </h3>
                <div
                  className={`inline-flex items-center gap-1.5 text-[11px] font-mono-tabular font-semibold ${
                    analytics.comparison.comparable ? 'text-[#00A9A5]' : 'text-[#F9C846]'
                  }`}
                >
                  {analytics.comparison.comparable ? (
                    <CheckCircle2 className="w-3.5 h-3.5" />
                  ) : (
                    <AlertTriangle className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {analytics.comparison.comparable ? 'LIKE-FOR-LIKE' : 'FORMAT VARIANCE'}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm">
                <div className="p-3.5 rounded-xl bg-[#081020] border border-[#1E3254]">
                  <div className="font-mono-tabular text-[10px] text-[#64748B]">PREVIOUS</div>
                  <div className="font-semibold text-white mt-0.5 truncate">
                    {analytics.comparison.previousAttempt.examName}
                  </div>
                  <div className="font-mono-tabular text-xs text-[#CBD5E1] mt-1">
                    {ensureAttemptSummary(analytics.comparison.previousAttempt).percentage ?? '—'}% ·{' '}
                    {analytics.comparison.previousAttempt.examDate}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#081020] border border-[#1E3254]">
                  <div className="font-mono-tabular text-[10px] text-[#64748B]">LATEST</div>
                  <div className="font-semibold text-white mt-0.5 truncate">
                    {analytics.comparison.latestAttempt.examName}
                  </div>
                  <div className="font-mono-tabular text-xs text-[#22D3EE] mt-1">
                    {ensureAttemptSummary(analytics.comparison.latestAttempt).percentage ?? '—'}% ·{' '}
                    {analytics.comparison.latestAttempt.examDate}
                  </div>
                </div>
                <div className="p-3.5 rounded-xl bg-[#081020] border border-[#1E3254]">
                  <div className="font-mono-tabular text-[10px] text-[#64748B]">NET DELTA</div>
                  <div className="font-display text-xl font-bold text-[#F9C846] mt-0.5 tabular-nums">
                    {analytics.comparison.percentageDelta !== null
                      ? `${analytics.comparison.percentageDelta >= 0 ? '+' : ''}${analytics.comparison.percentageDelta}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] font-mono-tabular text-[#64748B]">
                    {analytics.comparison.marksLostDelta !== null
                      ? `Lost marks: ${analytics.comparison.marksLostDelta >= 0 ? '+' : ''}${analytics.comparison.marksLostDelta}`
                      : 'Verify marks for delta'}
                  </div>
                </div>
              </div>
            </section>
          )}

          {/* Compact Activity Grid */}
          <section className="bg-[#0E1A30] border border-[#1E3254] rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarDays className="w-4 h-4 text-[#22D3EE]" />
                <h3 className="font-display text-sm font-bold tracking-wide text-white">
                  SESSION LOG
                </h3>
              </div>
              <span className="font-mono-tabular text-[11px] text-[#64748B]">
                {dailyActivity.length} ACTIVE DAY{dailyActivity.length === 1 ? '' : 'S'}
              </span>
            </div>

            {dailyActivity.length === 0 ? (
              <p className="text-xs text-[#94A3B8]">No daily sessions yet.</p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {dailyActivity.slice(0, 9).map((day) => (
                  <div
                    key={day.activityDate}
                    className="p-3 rounded-xl bg-[#081020] border border-[#1E3254] flex items-center justify-between text-xs font-mono-tabular"
                  >
                    <span className="font-semibold text-white">{day.activityDate}</span>
                    <div className="flex items-center gap-2">
                      <span className="px-1.5 py-0.5 rounded bg-[#0E1A30] text-[#22D3EE]">
                        {day.analysisCount} LAP
                      </span>
                      <span className="px-1.5 py-0.5 rounded bg-[#0E1A30] text-[#F9C846]">
                        {day.strategiesCompletedCount} PIT
                      </span>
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
