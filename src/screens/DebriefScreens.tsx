import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Circle,
  ClipboardCheck,
  Info,
  Radio,
  ShieldCheck,
  Square,
  Volume2,
  Wrench,
} from 'lucide-react';
import { ensureAttemptSummary, MISTAKE_CATEGORY_LABELS } from '../../shared/reconciliation';
import type {
  ExamMistakeRecord,
  HydratedExamAttempt,
  MarksSource,
  SavedExamAttempt,
  UserProfile,
} from '../../shared/types';
import { EngineersRadioChat } from '../components/EngineersRadioChat';
import { ScoreRingSvg } from '../components/MotorsportMotifs';
import { useSound } from '../context/SoundContext';
import { isSpeechSupported, speakRadioDebrief, stopRadioDebrief } from '../lib/radioAudio';

export type DebriefTab = 'overview' | 'mistakes' | 'strategy' | 'radio';

const MARKS_SOURCE_LABELS: Record<MarksSource, string> = {
  examiner_visible: 'Examiner-Visible Marks',
  student_manual_entry: 'Student-Entered Marks',
  ai_estimate: 'AI Estimate (Confirm)',
  mixed: 'Mixed Sources (Confirm)',
  unknown: 'Unverified / Unknown',
};

function DebriefTabBar({
  activeTab,
  onChangeTab,
  mistakesCount,
  strategiesCount,
  onBackToHistory,
}: {
  activeTab: DebriefTab;
  onChangeTab: (tab: DebriefTab) => void;
  mistakesCount: number;
  strategiesCount: number;
  onBackToHistory: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4">
      <button
        type="button"
        onClick={onBackToHistory}
        className="inline-flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-white transition-colors"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to Race History
      </button>

      <div
        role="tablist"
        aria-label="Debrief sections"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-lg bg-[#0E1A30] border border-[#1E3254]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          onClick={() => onChangeTab('overview')}
          className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'overview' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
          }`}
        >
          Performance Overview
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'mistakes'}
          onClick={() => onChangeTab('mistakes')}
          className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'mistakes' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
          }`}
        >
          Mistake Analysis ({mistakesCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'strategy'}
          onClick={() => onChangeTab('strategy')}
          className={`px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'strategy' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
          }`}
        >
          Pit-Stop Strategy ({strategiesCount})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'radio'}
          onClick={() => onChangeTab('radio')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
            activeTab === 'radio'
              ? 'bg-[#2D68BA] text-white'
              : 'text-[#22D3EE] hover:text-white'
          }`}
        >
          <Radio className="w-3.5 h-3.5" />
          Engineer’s Radio
        </button>
      </div>
    </div>
  );
}

// =============================================================================
// Screen 9: Performance Overview
// Screen 10: Mistake Analysis
// Screen 11: Pit-Stop Strategy & Live Engineer's Radio AI Chatbot
// =============================================================================
export function DebriefWorkspace({
  attempt,
  recentAttempts,
  userUid,
  profile,
  activeTab,
  onChangeTab,
  onToggleStrategy,
  onConfirmMistake,
  onBackToHistory,
}: {
  attempt: HydratedExamAttempt;
  recentAttempts: SavedExamAttempt[];
  userUid: string;
  profile: UserProfile | null;
  activeTab: DebriefTab;
  onChangeTab: (tab: DebriefTab) => void;
  onToggleStrategy: (strategyId: string, completed: boolean) => Promise<void>;
  onConfirmMistake: (mistakeId: string) => Promise<void>;
  onBackToHistory: () => void;
}) {
  const { soundEnabled, volume, playCue } = useSound();
  const summary = ensureAttemptSummary(attempt);
  const [speaking, setSpeaking] = useState(false);

  useEffect(() => {
    return () => stopRadioDebrief();
  }, []);

  const handleToggleRadioAudio = () => {
    if (speaking) {
      stopRadioDebrief();
      setSpeaking(false);
      return;
    }
    const text = attempt.radioDebrief?.summary || summary.keyInsight;
    const started = speakRadioDebrief({
      text,
      language: attempt.radioDebrief?.language || 'en',
      soundEnabled,
      volume,
      onEnd: () => setSpeaking(false),
    });
    if (started) setSpeaking(true);
  };

  return (
    <div className="space-y-6">
      <DebriefTabBar
        activeTab={activeTab}
        onChangeTab={(nextTab) => {
          playCue('transition');
          onChangeTab(nextTab);
        }}
        mistakesCount={attempt.mistakes.length}
        strategiesCount={attempt.strategies.length}
        onBackToHistory={onBackToHistory}
      />

      {/* Exam Identity Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E3254] pb-4">
        <div>
          <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
            {attempt.examName}
          </h2>
          <div className="text-xs text-[#94A3B8] mt-1 flex flex-wrap items-center gap-2">
            <span>{attempt.subject}</span>
            <span aria-hidden="true">·</span>
            <span>{attempt.classLevel}</span>
            <span aria-hidden="true">·</span>
            <span>{attempt.examType}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular">{attempt.examDate}</span>
            <span aria-hidden="true">·</span>
            <span className="text-[#22D3EE]">{MARKS_SOURCE_LABELS[summary.marksSource]}</span>
          </div>
        </div>
        {attempt.modelId && (
          <div className="text-xs font-mono-tabular text-[#64748B]">
            Engine: {attempt.modelId} · {attempt.analysisVersion}
          </div>
        )}
      </div>

      {activeTab === 'overview' && (
        <PerformanceOverviewView
          attempt={attempt}
          speaking={speaking}
          onToggleRadioAudio={handleToggleRadioAudio}
          onChangeTab={onChangeTab}
        />
      )}

      {activeTab === 'mistakes' && (
        <MistakeAnalysisView
          attempt={attempt}
          onConfirmMistake={onConfirmMistake}
          onOpenRadio={() => onChangeTab('radio')}
        />
      )}

      {activeTab === 'strategy' && (
        <PitStopStrategyView
          attempt={attempt}
          onToggleStrategy={async (id, completed) => {
            await onToggleStrategy(id, completed);
            if (completed) {
              playCue('confirm');
            }
          }}
          onOpenRadio={() => onChangeTab('radio')}
        />
      )}

      {activeTab === 'radio' && (
        <div className="space-y-6">
          {attempt.radioDebrief && (
            <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <Radio className="w-4 h-4 text-[#F9C846]" />
                  <span className="font-display text-xs font-semibold tracking-wider text-white">
                    POST-RACE SUMMARY BRIEFING ({attempt.radioDebrief.language === 'hi' ? 'HINDI' : 'ENGLISH'})
                  </span>
                </div>
                {isSpeechSupported() && (
                  <button
                    type="button"
                    onClick={handleToggleRadioAudio}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#12213C] hover:bg-[#193058] border border-[#1E3254] text-xs font-semibold text-white transition-colors"
                  >
                    {speaking ? (
                      <>
                        <Square className="w-3.5 h-3.5 text-[#F9C846]" />
                        Stop Briefing Audio
                      </>
                    ) : (
                      <>
                        <Volume2 className="w-3.5 h-3.5 text-[#22D3EE]" />
                        Play Summary Audio
                      </>
                    )}
                  </button>
                )}
              </div>
              <p className="text-sm text-[#CBD5E1] leading-relaxed">{attempt.radioDebrief.summary}</p>
            </section>
          )}

          <EngineersRadioChat
            userUid={userUid}
            profile={profile}
            activeAttempt={attempt}
            recentAttempts={recentAttempts}
          />
        </div>
      )}
    </div>
  );
}

function PerformanceOverviewView({
  attempt,
  speaking,
  onToggleRadioAudio,
  onChangeTab,
}: {
  attempt: HydratedExamAttempt;
  speaking: boolean;
  onToggleRadioAudio: () => void;
  onChangeTab: (tab: DebriefTab) => void;
}) {
  const summary = ensureAttemptSummary(attempt);

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 flex flex-col sm:flex-row items-center gap-8">
          <ScoreRingSvg
            marksObtained={summary.marksObtained}
            maximumMarks={summary.maximumMarks}
            percentage={summary.percentage}
          />
          <div className="flex-1 w-full grid grid-cols-2 gap-6">
            <div>
              <div className="text-xs text-[#94A3B8]">Marks Lost</div>
              <div className="font-display text-3xl font-bold text-[#F9C846] mt-1 tabular-nums">
                {summary.marksLost !== null ? summary.marksLost : '—'}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                {summary.marksLost !== null ? 'Verified deterministically' : 'Pending verification'}
              </div>
            </div>
            <div>
              <div className="text-xs text-[#94A3B8]">Overall Performance</div>
              <div className="font-display text-2xl font-bold text-[#22D3EE] mt-1">
                {summary.overallBand}
              </div>
              <div className="text-xs text-[#64748B] mt-1">
                Coverage: {summary.coverageStatus}
              </div>
            </div>
            <div className="col-span-2 pt-3 border-t border-[#1E3254] flex flex-wrap items-center gap-4 text-xs text-[#94A3B8]">
              <span>
                Evidenced mistakes:{' '}
                <strong className="text-white font-mono-tabular">{attempt.mistakes.length}</strong>
              </span>
              <span aria-hidden="true">·</span>
              <span>
                Pit-Stop actions:{' '}
                <strong className="text-white font-mono-tabular">{attempt.strategies.length}</strong>
              </span>
              {attempt.counts?.pagesProcessed ? (
                <>
                  <span aria-hidden="true">·</span>
                  <span>
                    Pages analysed:{' '}
                    <strong className="text-white font-mono-tabular">
                      {attempt.counts.pagesProcessed}
                    </strong>
                  </span>
                </>
              ) : null}
            </div>
          </div>
        </div>

        {/* One Key Insight Card */}
        <div className="lg:col-span-5 bg-[#0E1A30] border border-[#F9C846]/40 rounded-xl p-6 flex flex-col justify-between gap-4">
          <div className="space-y-2.5">
            <div className="flex items-center gap-2 text-xs font-display font-semibold tracking-wider text-[#F9C846]">
              <Info className="w-4 h-4" />
              <span>KEY INSIGHT</span>
            </div>
            <p className="text-sm sm:text-base text-[#E6EBF5] leading-relaxed">
              {summary.keyInsight}
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5 pt-3 border-t border-[#1E3254]">
            <button
              type="button"
              onClick={() => onChangeTab('mistakes')}
              className="px-3 py-2 rounded-lg bg-[#12213C] hover:bg-[#193058] border border-[#1E3254] text-xs font-semibold text-white transition-colors"
            >
              Inspect Mistakes
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('strategy')}
              className="px-3 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-xs font-semibold text-white transition-colors"
            >
              Pit-Stop Plan
            </button>
            <button
              type="button"
              onClick={() => onChangeTab('radio')}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#22D3EE]/50 text-xs font-semibold text-[#22D3EE] transition-colors"
            >
              <Radio className="w-3.5 h-3.5" />
              Ask Engineer’s Radio
            </button>
          </div>
        </div>
      </div>

      {/* Section Performance Comparison */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-4">
          <h3 className="font-display text-base font-semibold text-white">Section Performance</h3>
          <span className="text-xs font-mono-tabular text-[#94A3B8]">
            {attempt.sections.length} section{attempt.sections.length === 1 ? '' : 's'} reconciled
          </span>
        </div>

        {attempt.sections.length === 0 ? (
          <p className="text-sm text-[#94A3B8]">
            No distinct section totals were readable from this submission. Review question-level findings under Mistake Analysis.
          </p>
        ) : (
          <div className="space-y-4">
            {attempt.sections.map((sec) => {
              const pct = sec.percentage ?? 0;
              return (
                <div key={sec.sectionId} className="space-y-1.5">
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <div className="min-w-0">
                      <span className="font-medium text-[#E6EBF5]">{sec.sectionName}</span>
                      {sec.topic && (
                        <span className="text-xs text-[#94A3B8] ml-2">· {sec.topic}</span>
                      )}
                    </div>
                    <div className="font-mono-tabular text-xs shrink-0 flex items-center gap-3">
                      <span className="text-[#94A3B8]">
                        {sec.marksObtained !== null
                          ? `${sec.marksObtained} / ${sec.maximumMarks}`
                          : `Unknown / ${sec.maximumMarks}`}
                      </span>
                      <span className="text-[#22D3EE] font-semibold w-12 text-right">
                        {sec.percentage !== null ? `${sec.percentage}%` : '—'}
                      </span>
                    </div>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[#081020] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-500 ${
                        sec.percentage === null
                          ? 'bg-[#475569]'
                          : pct >= 80
                          ? 'bg-[#00A9A5]'
                          : pct >= 60
                          ? 'bg-[#3B82F6]'
                          : 'bg-[#F9C846]'
                      }`}
                      style={{ width: `${sec.percentage !== null ? Math.max(2, pct) : 0}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Engineer's Radio Summary Card + CTA to Interactive Chatbot */}
      {attempt.radioDebrief && (
        <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Radio className="w-5 h-5 text-[#22D3EE]" />
              <div>
                <h3 className="font-display text-base font-semibold text-white">Engineer’s Radio</h3>
                <p className="text-xs text-[#94A3B8]">
                  Supportive post-exam debrief ({attempt.radioDebrief.language === 'hi' ? 'Hindi' : 'English'}) + live interactive Q&A
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {isSpeechSupported() && (
                <button
                  type="button"
                  onClick={onToggleRadioAudio}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#12213C] hover:bg-[#193058] border border-[#1E3254] text-xs font-semibold text-white transition-colors"
                >
                  {speaking ? (
                    <>
                      <Square className="w-3.5 h-3.5 text-[#F9C846]" />
                      Stop Audio
                    </>
                  ) : (
                    <>
                      <Volume2 className="w-3.5 h-3.5 text-[#22D3EE]" />
                      Play Radio Debrief
                    </>
                  )}
                </button>
              )}
              <button
                type="button"
                onClick={() => onChangeTab('radio')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-xs font-semibold text-white transition-colors"
              >
                <Radio className="w-3.5 h-3.5" />
                Open Live Radio Chat
              </button>
            </div>
          </div>

          <p className="text-sm text-[#E6EBF5] leading-relaxed">{attempt.radioDebrief.summary}</p>

          {(attempt.radioDebrief.strengths.length > 0 || attempt.radioDebrief.focusAreas.length > 0) && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-[#1E3254]">
              {attempt.radioDebrief.strengths.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-[#00A9A5] mb-1.5">What Held Strong</div>
                  <ul className="space-y-1 text-xs text-[#CBD5E1]">
                    {attempt.radioDebrief.strengths.map((s, i) => (
                      <li key={i}>• {s}</li>
                    ))}
                  </ul>
                </div>
              )}
              {attempt.radioDebrief.focusAreas.length > 0 && (
                <div>
                  <div className="text-xs font-semibold text-[#F9C846] mb-1.5">Primary Focus Areas</div>
                  <ul className="space-y-1 text-xs text-[#CBD5E1]">
                    {attempt.radioDebrief.focusAreas.map((f, i) => (
                      <li key={i}>• {f}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </section>
      )}

      {/* Honest Limitations & Provenance Disclosure */}
      {attempt.limitations.length > 0 && (
        <section className="bg-[#0A1326] border border-[#1E3254] rounded-xl p-5 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#F9C846]">
            <AlertTriangle className="w-4 h-4" />
            <span>Analysis Limitations & Verification Notes</span>
          </div>
          <ul className="space-y-1.5 text-xs text-[#94A3B8]">
            {attempt.limitations.map((lim, idx) => (
              <li key={idx}>• {lim}</li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// =============================================================================
// Screen 10: Mistake Analysis
// =============================================================================
type MistakeFilterGroup = 'all' | 'conceptual' | 'calculation' | 'presentation' | 'other';

function mapMistakeToGroup(m: ExamMistakeRecord): MistakeFilterGroup {
  if (
    m.category === 'conceptual_misunderstanding' ||
    m.category === 'incorrect_formula' ||
    m.category === 'incorrect_interpretation'
  ) {
    return 'conceptual';
  }
  if (m.category === 'calculation_error' || m.category === 'incorrect_unit') {
    return 'calculation';
  }
  if (
    m.category === 'presentation_working_step' ||
    m.category === 'diagram_labelling_issue' ||
    m.category === 'incomplete_explanation' ||
    m.category === 'missing_key_point'
  ) {
    return 'presentation';
  }
  return 'other';
}

function MistakeAnalysisView({
  attempt,
  onConfirmMistake,
  onOpenRadio,
}: {
  attempt: HydratedExamAttempt;
  onConfirmMistake: (mistakeId: string) => Promise<void>;
  onOpenRadio: () => void;
}) {
  const [filter, setFilter] = useState<MistakeFilterGroup>('all');
  const [expandedId, setExpandedId] = useState<string | null>(attempt.mistakes[0]?.mistakeId ?? null);
  const [showQuestions, setShowQuestions] = useState(false);

  const counts = {
    all: attempt.mistakes.length,
    conceptual: attempt.mistakes.filter((m) => mapMistakeToGroup(m) === 'conceptual').length,
    calculation: attempt.mistakes.filter((m) => mapMistakeToGroup(m) === 'calculation').length,
    presentation: attempt.mistakes.filter((m) => mapMistakeToGroup(m) === 'presentation').length,
    other: attempt.mistakes.filter((m) => mapMistakeToGroup(m) === 'other').length,
  };

  const filtered =
    filter === 'all' ? attempt.mistakes : attempt.mistakes.filter((m) => mapMistakeToGroup(m) === filter);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5 p-1 rounded-lg bg-[#0E1A30] border border-[#1E3254]">
          {(
            [
              ['all', `All (${counts.all})`],
              ['conceptual', `Conceptual & Formula (${counts.conceptual})`],
              ['calculation', `Calculation & Units (${counts.calculation})`],
              ['presentation', `Presentation & Steps (${counts.presentation})`],
              ['other', `Other (${counts.other})`],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                filter === id ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {attempt.questions.length > 0 && (
            <button
              type="button"
              onClick={() => setShowQuestions((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] text-xs font-medium text-[#E6EBF5]"
            >
              <BookOpen className="w-3.5 h-3.5 text-[#22D3EE]" />
              {showQuestions
                ? 'Hide Extracted Questions'
                : `View All Extracted Questions (${attempt.questions.length})`}
            </button>
          )}
        </div>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-8 text-center space-y-2">
          <ClipboardCheck className="w-6 h-6 text-[#00A9A5] mx-auto" />
          <p className="text-sm font-medium text-white">
            {attempt.inputMode === 'manual'
              ? 'No question-level mistakes in Manual Marks Entry mode'
              : 'No evidenced mistakes match this filter'}
          </p>
          <p className="text-xs text-[#94A3B8] max-w-md mx-auto">
            {attempt.inputMode === 'manual'
              ? 'Pit Wall does not fabricate question-level mistakes from manual section totals. Upload a marked answer sheet to unlock question-by-question diagnosis.'
              : 'Try selecting All to view every evidenced finding from this attempt.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((m) => {
            const expanded = expandedId === m.mistakeId;
            return (
              <div
                key={m.mistakeId}
                className="bg-[#0E1A30] border border-[#1E3254] rounded-xl overflow-hidden"
              >
                <button
                  type="button"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : m.mistakeId)}
                  className="w-full px-5 py-4 flex items-start justify-between gap-4 hover:bg-[#12213C] transition-colors text-left"
                >
                  <div className="space-y-1.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="font-display font-bold text-white">{m.questionNumber}</span>
                      {m.marksLost !== null && (
                        <>
                          <span aria-hidden="true" className="text-[#64748B]">·</span>
                          <span className="font-mono-tabular font-semibold text-[#F9C846]">
                            −{m.marksLost} mark{m.marksLost === 1 ? '' : 's'}
                          </span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-[#64748B]">·</span>
                      <span className="text-[#22D3EE]">{MISTAKE_CATEGORY_LABELS[m.category]}</span>
                      {m.pageReference && (
                        <>
                          <span aria-hidden="true" className="text-[#64748B]">·</span>
                          <span className="font-mono-tabular text-[#94A3B8]">{m.pageReference}</span>
                        </>
                      )}
                    </div>
                    <p className="text-sm text-[#E6EBF5]">{m.description}</p>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono-tabular text-[#94A3B8]">
                      <span>Topic: {m.topic}</span>
                      <span aria-hidden="true">·</span>
                      <span>Evidence: {m.evidenceType}</span>
                      <span aria-hidden="true">·</span>
                      <span>Confidence: {m.confidence}</span>
                      {m.needsConfirmation && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#F9C846]">Needs confirmation</span>
                        </>
                      )}
                    </div>
                  </div>
                  {expanded ? (
                    <ChevronUp className="w-4 h-4 text-[#94A3B8] shrink-0 mt-1" />
                  ) : (
                    <ChevronDown className="w-4 h-4 text-[#94A3B8] shrink-0 mt-1" />
                  )}
                </button>

                {expanded && (
                  <div className="px-5 pb-5 pt-3 border-t border-[#1E3254] bg-[#0A1326] space-y-4 text-sm">
                    <div>
                      <div className="text-xs font-semibold text-[#94A3B8] mb-1">
                        Supporting Paper Evidence
                      </div>
                      <p className="text-sm text-[#E6EBF5] leading-relaxed">{m.evidence}</p>
                    </div>
                    <div>
                      <div className="text-xs font-semibold text-[#00A9A5] mb-1">
                        Suggested Correction
                      </div>
                      <p className="text-sm text-[#CBD5E1] leading-relaxed">{m.suggestedCorrection}</p>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-[#1E3254]">
                      <button
                        type="button"
                        onClick={onOpenRadio}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] text-xs font-semibold text-[#22D3EE]"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        Ask Engineer’s Radio for Step-by-Step Walkthrough
                      </button>

                      {m.needsConfirmation && (
                        <button
                          type="button"
                          onClick={() => void onConfirmMistake(m.mistakeId)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold shrink-0"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Mark Confirmed
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Extracted Questions Table (On-Demand Detail including Red-Pen Annotations & Scheme Criteria) */}
      {showQuestions && attempt.questions.length > 0 && (
        <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl overflow-hidden">
          <div className="px-5 py-3.5 border-b border-[#1E3254] text-sm font-display font-semibold text-white">
            Extracted Question Telemetry ({attempt.questions.length})
          </div>
          <div className="divide-y divide-[#1E3254]">
            {attempt.questions.map((q) => (
              <div key={q.questionId} className="p-4 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="font-display font-semibold text-white">
                    {q.questionNumber}
                    {q.subquestion ? ` (${q.subquestion})` : ''}
                    {q.topic && (
                      <span className="font-sans font-normal text-[#94A3B8] ml-2">· {q.topic}</span>
                    )}
                  </div>
                  <div className="font-mono-tabular text-[#22D3EE]">
                    {q.awardedMarks !== null ? q.awardedMarks : 'Unknown'} / {q.maximumMarks ?? '?'} ({q.marksSource})
                  </div>
                </div>
                {q.questionText && (
                  <p className="text-[#94A3B8]">
                    <span className="text-[#E6EBF5]">Question:</span> {q.questionText}
                  </p>
                )}
                {q.studentAnswer && (
                  <p className="text-[#CBD5E1]">
                    <span className="text-[#94A3B8]">Student answer:</span> {q.studentAnswer}
                  </p>
                )}
                {q.examinerAnnotation && (
                  <p className="text-[#F9C846]">
                    <span className="font-semibold">Examiner annotation:</span> {q.examinerAnnotation}
                  </p>
                )}
                {q.expectedAnswer && (
                  <p className="text-[#94A3B8]">
                    <span className="text-[#00A9A5]">Expected:</span> {q.expectedAnswer}
                  </p>
                )}
                {q.markingCriteria && (
                  <p className="text-[#94A3B8]">
                    <span className="text-[#3B82F6]">Scheme criteria:</span> {q.markingCriteria}
                  </p>
                )}
                {q.evidenceReferences.length > 0 && (
                  <div className="font-mono-tabular text-[11px] text-[#64748B]">
                    Refs: {q.evidenceReferences.join(' · ')} · Confidence: {q.extractionConfidence}
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// =============================================================================
// Screen 11: Pit-Stop Strategy
// =============================================================================
function PitStopStrategyView({
  attempt,
  onToggleStrategy,
  onOpenRadio,
}: {
  attempt: HydratedExamAttempt;
  onToggleStrategy: (strategyId: string, completed: boolean) => Promise<void>;
  onOpenRadio: () => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const completedCount = attempt.strategies.filter((s) => s.completed).length;

  return (
    <div className="space-y-6">
      <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <Wrench className="w-5 h-5 text-[#F9C846]" />
          <div>
            <h3 className="font-display text-base font-semibold text-white">Your Pit-Stop Strategy</h3>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Prioritised, measurable actions derived from your actual examination findings. Tick off each drill as you complete it.
            </p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <span className="font-mono-tabular text-xs text-[#22D3EE]">
            {completedCount} / {attempt.strategies.length} completed
          </span>
          <button
            type="button"
            onClick={onOpenRadio}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-semibold text-[#22D3EE]"
          >
            <Radio className="w-3.5 h-3.5" />
            Practice with Engineer’s Radio
          </button>
        </div>
      </div>

      {attempt.strategies.length === 0 ? (
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-8 text-center text-sm text-[#94A3B8]">
          No strategies were generated for this attempt.
        </div>
      ) : (
        <div className="space-y-4">
          {attempt.strategies.map((st, idx) => {
            const num = String(idx + 1).padStart(2, '0');
            return (
              <div
                key={st.strategyId}
                className={`rounded-xl border p-5 sm:p-6 transition-colors ${
                  st.completed
                    ? 'bg-[#0A1326] border-[#00A9A5]/50'
                    : 'bg-[#0E1A30] border-[#1E3254]'
                }`}
              >
                <div className="flex items-start gap-4">
                  <div
                    className={`w-10 h-10 rounded-lg border flex items-center justify-center font-display text-sm font-bold shrink-0 ${
                      st.completed
                        ? 'bg-[#00A9A5]/15 border-[#00A9A5] text-[#00A9A5]'
                        : 'bg-[#102A56] border-[#2D68BA] text-[#F9C846]'
                    }`}
                  >
                    {num}
                  </div>

                  <div className="flex-1 min-w-0 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <h4
                          className={`font-display text-base font-semibold ${
                            st.completed ? 'line-through text-[#94A3B8]' : 'text-white'
                          }`}
                        >
                          {st.title}
                        </h4>
                        <p className="text-sm text-[#E6EBF5] mt-1">{st.action}</p>
                      </div>

                      <button
                        type="button"
                        disabled={busyId === st.strategyId}
                        onClick={async () => {
                          setBusyId(st.strategyId);
                          try {
                            await onToggleStrategy(st.strategyId, !st.completed);
                          } finally {
                            setBusyId(null);
                          }
                        }}
                        className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors shrink-0 ${
                          st.completed
                            ? 'bg-[#00A9A5]/15 border-[#00A9A5] text-[#00A9A5]'
                            : 'bg-[#12213C] hover:bg-[#193058] border-[#1E3254] text-white'
                        }`}
                      >
                        {st.completed ? (
                          <>
                            <CheckCircle2 className="w-4 h-4" />
                            Completed
                          </>
                        ) : (
                          <>
                            <Circle className="w-4 h-4 text-[#94A3B8]" />
                            Mark Done
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-3 border-t border-[#1E3254] text-xs">
                      <div>
                        <span className="font-semibold text-[#94A3B8]">Why It Matters: </span>
                        <span className="text-[#CBD5E1]">{st.reason}</span>
                        {st.supportingEvidence && (
                          <div className="mt-1 text-[#64748B]">
                            Evidence: {st.supportingEvidence}
                          </div>
                        )}
                      </div>
                      <div className="space-y-1.5">
                        <div>
                          <span className="font-semibold text-[#22D3EE]">Practice Target: </span>
                          <span className="text-[#E6EBF5]">{st.practiceActivity}</span>
                        </div>
                        <div>
                          <span className="font-semibold text-[#F9C846]">Expected Outcome: </span>
                          <span className="text-[#CBD5E1]">{st.expectedOutcome}</span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
