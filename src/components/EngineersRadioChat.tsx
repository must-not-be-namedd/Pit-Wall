import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Loader2,
  Radio,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  HydratedExamAttempt,
  RadioChatTurn,
  SavedExamAttempt,
  UserProfile,
} from '../../shared/types';
import { streamEngineersRadioChat } from '../lib/apiClient';
import { isSpeechSupported, speakRadioDebrief, stopRadioDebrief } from '../lib/radioAudio';
import { useSound } from '../context/SoundContext';

function sanitizeRadioPlainText(raw: string): string {
  return raw
    // Convert common LaTeX fractions and functions into plain readable English
    .replace(/\\frac\{([^{}]+)\}\{([^{}]+)\}/g, '($1)/($2)')
    .replace(/\\sqrt\{([^{}]+)\}/g, 'sqrt($1)')
    .replace(/\\int(?:_([^\s^]+))?(?:\^([^\s]+))?/g, 'integral ')
    .replace(/\\(sin|cos|tan|cot|sec|csc|log|ln)\b/g, '$1')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\theta\b/g, 'theta')
    .replace(/\\times\b/g, 'x')
    .replace(/\\cdot\b/g, '*')
    .replace(/\\ge\b|\\geq\b/g, '>=')
    .replace(/\\le\b|\\leq\b/g, '<=')
    .replace(/\\neq\b/g, '!=')
    .replace(/\\pm\b/g, '+/-')
    .replace(/\\(left|right|Big|big|Bigg|bigg|text|mathrm|displaystyle)\b/g, '')
    .replace(/\\[,;:!]/g, ' ')
    .replace(/\$\$/g, '')
    .replace(/\$/g, '')
    .replace(/^\s*---+\s*$/gm, '')
    .replace(/\{([^{}]{1,24})\}/g, '$1')
    .replace(/[ \t]{2,}/g, ' ');
}

function renderFormattedMessage(text: string): React.ReactNode {
  const cleaned = sanitizeRadioPlainText(text);
  const lines = cleaned.split('\n');
  const elements: React.ReactNode[] = [];
  let keyCounter = 0;

  const formatInline = (line: string): React.ReactNode[] => {
    const tokens = line.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
    return tokens.map((tok, idx) => {
      if (tok.startsWith('**') && tok.endsWith('**')) {
        return (
          <strong key={idx} className="font-semibold text-white">
            {tok.slice(2, -2)}
          </strong>
        );
      }
      if (tok.startsWith('`') && tok.endsWith('`')) {
        return (
          <code
            key={idx}
            className="px-1.5 py-0.5 rounded bg-[#081020] border border-[#1E3254] font-mono-tabular text-xs text-[#22D3EE]"
          >
            {tok.slice(1, -1)}
          </code>
        );
      }
      return <React.Fragment key={idx}>{tok}</React.Fragment>;
    });
  };

  for (let i = 0; i < lines.length; i += 1) {
    const raw = lines[i];
    const trimmed = raw.trim();
    keyCounter += 1;

    if (!trimmed) {
      elements.push(<div key={keyCounter} className="h-2" />);
      continue;
    }

    if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
      const heading = trimmed.replace(/^#{2,3}\s+/, '');
      elements.push(
        <h4 key={keyCounter} className="font-display text-xs sm:text-sm font-semibold text-[#F9C846] pt-1">
          {heading}
        </h4>
      );
      continue;
    }

    if (/^[-*•]\s+/.test(trimmed)) {
      elements.push(
        <div key={keyCounter} className="flex items-start gap-2 pl-1">
          <span className="text-[#22D3EE] mt-0.5 shrink-0">•</span>
          <span>{formatInline(trimmed.replace(/^[-*•]\s+/, ''))}</span>
        </div>
      );
      continue;
    }

    const numMatch = trimmed.match(/^(\d+\.)\s+(.*)$/);
    if (numMatch) {
      elements.push(
        <div key={keyCounter} className="flex items-start gap-2 pl-1">
          <span className="font-mono-tabular text-xs font-semibold text-[#F9C846] mt-0.5 shrink-0">
            {numMatch[1]}
          </span>
          <span>{formatInline(numMatch[2])}</span>
        </div>
      );
      continue;
    }

    elements.push(
      <p key={keyCounter} className="leading-relaxed">
        {formatInline(raw)}
      </p>
    );
  }

  return elements;
}

export function EngineersRadioChat({
  userUid,
  profile,
  activeAttempt,
  recentAttempts,
  compact = false,
}: {
  userUid: string;
  profile: UserProfile | null;
  activeAttempt?: HydratedExamAttempt | null;
  recentAttempts: SavedExamAttempt[];
  compact?: boolean;
}) {
  const { soundEnabled, volume, playCue } = useSound();
  const storageKey = `pitwall_radio_chat_${userUid}_${activeAttempt?.attemptId || 'global'}`;

  const [turns, setTurns] = useState<RadioChatTurn[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const raw = sessionStorage.getItem(storageKey);
      return raw ? (JSON.parse(raw) as RadioChatTurn[]) : [];
    } catch {
      return [];
    }
  });
  const [input, setInput] = useState('');
  const [streaming, setStreaming] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [activeModel, setActiveModel] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [lastFailedPrompt, setLastFailedPrompt] = useState<string | null>(null);
  const [speakingTurnId, setSpeakingTurnId] = useState<string | null>(null);
  const [followUpChips, setFollowUpChips] = useState<string[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const streamingTextRef = useRef<string>('');
  const manualStopHandledRef = useRef<boolean>(false);

  const isRadioActive = streaming || speakingTurnId !== null;

  // Reload isolated session history when switching attempts or users
  useEffect(() => {
    try {
      const raw = sessionStorage.getItem(storageKey);
      setTurns(raw ? (JSON.parse(raw) as RadioChatTurn[]) : []);
    } catch {
      setTurns([]);
    }
    setErrorMsg(null);
    setStreamingText('');
  }, [storageKey]);

  // Persist user-scoped session conversation
  useEffect(() => {
    try {
      sessionStorage.setItem(storageKey, JSON.stringify(turns.slice(-24)));
    } catch {
      // Ignore storage limits
    }
  }, [turns, storageKey]);

  // Auto-scroll to newest turn smoothly
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, [turns, streamingText]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopRadioDebrief();
    };
  }, []);

  const defaultPrompts = useMemo(() => {
    if (activeAttempt) {
      const list: string[] = [];
      if (activeAttempt.mistakes.length > 0) {
        const m0 = activeAttempt.mistakes[0];
        list.push(`Why did I lose marks in ${m0.questionNumber}, and how do I write a full-marks answer?`);
        list.push(`Walk me step by step through the correct method for ${m0.questionNumber}.`);
        list.push(`Give me 3 board-level practice questions on ${m0.topic || activeAttempt.subject}.`);
      } else {
        list.push(`Break down my section scores in ${activeAttempt.examName} and where I lost the most marks.`);
        list.push(`Give me 3 practice questions for my weakest section in ${activeAttempt.subject}.`);
      }
      if (activeAttempt.strategies.length > 0) {
        list.push(`Explain how to execute my #1 Pit-Stop Strategy ("${activeAttempt.strategies[0].title}").`);
      }
      if (recentAttempts.length >= 2) {
        list.push(`Compare this exam against my previous saved attempts and highlight recurring weaknesses.`);
      }
      return list.slice(0, 4);
    }

    if (recentAttempts.length > 0) {
      return [
        `Compare my performance across my ${recentAttempts.length} saved exam${recentAttempts.length === 1 ? '' : 's'}.`,
        `What are my biggest focus areas in ${recentAttempts[0].subject} right now?`,
        `Create a focused 30-minute Pit-Stop practice session for ${recentAttempts[0].subject}.`,
        `How can I avoid calculation and step-marking deductions in board exams?`,
      ];
    }

    return [
      `How can I use Pit Wall to diagnose lost marks on my next test paper?`,
      `Give me 3 step-by-step practice questions for ${profile?.classLevel || 'Class 12'} Mathematics.`,
      `How do board examiners award step marks when a final numerical answer has an arithmetic slip?`,
    ];
  }, [activeAttempt, recentAttempts, profile?.classLevel]);

  const sendQuestion = async (rawQuestion: string) => {
    const question = rawQuestion.trim();
    if (!question || streaming) return;

    setErrorMsg(null);
    setLastFailedPrompt(null);
    setInput('');
    // Stop any previous spoken turn cleanly and fire push-to-talk radio chirp
    stopRadioDebrief();
    setSpeakingTurnId(null);
    playCue('radio_ptt');

    const userTurn: RadioChatTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      content: question,
      createdAt: new Date().toISOString(),
      groundedAttemptId: activeAttempt?.attemptId ?? null,
    };

    const historyForApi = turns
      .filter((t) => !t.error)
      .slice(-14)
      .map((t) => ({ role: t.role, content: t.content }));

    setTurns((prev) => [...prev, userTurn]);
    setStreaming(true);
    setStreamingText('');
    streamingTextRef.current = '';
    manualStopHandledRef.current = false;

    const controller = new AbortController();
    abortRef.current = controller;

    let accumulated = '';
    try {
      const result = await streamEngineersRadioChat({
        payload: {
          message: question,
          history: historyForApi,
          preferredLanguage: profile?.preferredLanguage || 'en',
          studentContext: {
            displayName: profile?.displayName,
            classLevel: profile?.classLevel,
            board: profile?.board,
            goal: profile?.goal ?? null,
          },
          activeAttempt: activeAttempt ?? null,
          recentAttempts: recentAttempts.slice(0, 12),
        },
        signal: controller.signal,
        onMeta: (meta) => {
          if (controller.signal.aborted) return;
          setActiveModel(meta.modelId);
          if (meta.suggestedFollowUps.length > 0) {
            setFollowUpChips(meta.suggestedFollowUps);
          }
        },
        onDelta: (delta) => {
          if (controller.signal.aborted) return;
          accumulated += delta;
          streamingTextRef.current = accumulated;
          setStreamingText(accumulated);
        },
      });

      if (controller.signal.aborted || manualStopHandledRef.current) return;

      const finalContent = (result.fullText || accumulated).trim();
      if (!finalContent) {
        setErrorMsg('Engineer’s Radio returned an empty transmission. Click Retry to resend.');
        setLastFailedPrompt(question);
        playCue('alert');
        return;
      }

      const engineerTurn: RadioChatTurn = {
        id: `e_${Date.now()}`,
        role: 'engineer',
        content: finalContent,
        createdAt: new Date().toISOString(),
        suggestedFollowUps: result.suggestedFollowUps,
        groundedAttemptId: activeAttempt?.attemptId ?? null,
      };
      setTurns((prev) => [...prev, engineerTurn]);
      if (result.suggestedFollowUps.length > 0) {
        setFollowUpChips(result.suggestedFollowUps);
      }

      // Automatically speak Engineer's Radio reply aloud whenever sound is enabled
      if (soundEnabled && isSpeechSupported()) {
        const started = speakRadioDebrief({
          text: sanitizeRadioPlainText(finalContent),
          language: profile?.preferredLanguage || 'en',
          soundEnabled,
          volume,
          skipChime: true,
          onEnd: () => setSpeakingTurnId(null),
        });
        if (started) {
          setSpeakingTurnId(engineerTurn.id);
        }
      } else {
        playCue('confirm');
      }
    } catch (err) {
      if (controller.signal.aborted || manualStopHandledRef.current) {
        if (!manualStopHandledRef.current && accumulated.trim()) {
          setTurns((prev) => [
            ...prev,
            {
              id: `e_stop_${Date.now()}`,
              role: 'engineer',
              content: `${accumulated.trim()}\n\n*(Transmission stopped)*`,
              createdAt: new Date().toISOString(),
              groundedAttemptId: activeAttempt?.attemptId ?? null,
            },
          ]);
        }
      } else {
        const message =
          err instanceof Error ? err.message : 'Unable to reach Engineer’s Radio. Check connection and retry.';
        setErrorMsg(message);
        setLastFailedPrompt(question);
        playCue('alert');
      }
    } finally {
      setStreaming(false);
      setStreamingText('');
      streamingTextRef.current = '';
      abortRef.current = null;
    }
  };

  const handleStopRadio = () => {
    // 1. Immediately kill any active speech playback
    stopRadioDebrief();
    setSpeakingTurnId(null);

    // 2. Immediately abort any active SSE stream and commit partial text cleanly without waiting
    if (streaming || abortRef.current) {
      manualStopHandledRef.current = true;
      const partial = streamingTextRef.current.trim();
      abortRef.current?.abort();
      abortRef.current = null;
      setStreaming(false);
      setStreamingText('');
      streamingTextRef.current = '';
      if (partial) {
        setTurns((prev) => [
          ...prev,
          {
            id: `e_stop_${Date.now()}`,
            role: 'engineer',
            content: `${partial}\n\n*(Radio transmission stopped)*`,
            createdAt: new Date().toISOString(),
            groundedAttemptId: activeAttempt?.attemptId ?? null,
          },
        ]);
      }
    }
    playCue('steering_click');
  };

  const handleRetryLast = () => {
    if (lastFailedPrompt) {
      // Remove trailing user message that failed so we don't duplicate it
      setTurns((prev) => {
        if (prev.length > 0 && prev[prev.length - 1].role === 'user' && prev[prev.length - 1].content === lastFailedPrompt) {
          return prev.slice(0, -1);
        }
        return prev;
      });
      void sendQuestion(lastFailedPrompt);
      return;
    }
    const lastUser = [...turns].reverse().find((t) => t.role === 'user');
    if (lastUser) {
      void sendQuestion(lastUser.content);
    }
  };

  const handleToggleSpeakTurn = (turn: RadioChatTurn) => {
    if (speakingTurnId === turn.id) {
      stopRadioDebrief();
      setSpeakingTurnId(null);
      return;
    }
    const started = speakRadioDebrief({
      text: sanitizeRadioPlainText(turn.content),
      language: profile?.preferredLanguage || 'en',
      soundEnabled,
      volume,
      onEnd: () => setSpeakingTurnId(null),
    });
    if (started) setSpeakingTurnId(turn.id);
  };

  const displayedChips = followUpChips.length > 0 ? followUpChips : defaultPrompts;

  return (
    <section
      aria-label="Engineer's Radio conversational assistant"
      className="bg-[#0E1A30] border border-[#1E3254] rounded-xl overflow-hidden flex flex-col"
    >
      {/* Pit-Wall Intercom Header */}
      <div className="px-5 py-4 bg-[#0A1326] border-b border-[#1E3254] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-[#102A56] border border-[#2D68BA]/70 flex items-center justify-center shrink-0">
            <Radio className="w-4 h-4 text-[#22D3EE]" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="font-display text-sm sm:text-base font-bold text-white tracking-wide">
                Engineer’s Radio
              </h3>
              <span className="px-2 py-0.5 rounded bg-[#00A9A5]/15 border border-[#00A9A5]/40 font-mono-tabular text-[10px] font-semibold text-[#22D3EE]">
                LIVE AI RACE ENGINEER
              </span>
            </div>
            <p className="text-xs text-[#94A3B8] truncate">
              Your Personal Academic Race Engineer ·{' '}
              {activeAttempt
                ? `Grounded in "${activeAttempt.examName}" (${activeAttempt.mistakes.length} mistake${activeAttempt.mistakes.length === 1 ? '' : 's'}, ${recentAttempts.length} saved exam${recentAttempts.length === 1 ? '' : 's'})`
                : recentAttempts.length > 0
                ? `Grounded in ${recentAttempts.length} saved exam attempt${recentAttempts.length === 1 ? '' : 's'}`
                : 'No saved reports yet — general academic guidance mode'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeModel && (
            <span className="hidden sm:inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#64748B]">
              <ShieldCheck className="w-3.5 h-3.5 text-[#00A9A5]" />
              {activeModel}
            </span>
          )}
          {/* Always-visible Stop Radio control — instantly halts active stream & voice audio */}
          <button
            type="button"
            onClick={handleStopRadio}
            disabled={!isRadioActive}
            aria-label="Stop Radio transmission and voice audio"
            title={isRadioActive ? 'Stop Radio immediately' : 'Radio idle'}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-bold border transition-colors ${
              isRadioActive
                ? 'bg-[#F9C846] hover:bg-[#FBD46D] border-[#F9C846] text-[#081020] shadow-[0_0_12px_rgba(249,200,70,0.3)]'
                : 'bg-[#081020] border-[#1E3254] text-[#64748B] opacity-60 cursor-not-allowed'
            }`}
          >
            <Square className="w-3 h-3 fill-current" />
            <span>Stop Radio</span>
          </button>
          {turns.length > 0 && (
            <button
              type="button"
              onClick={() => {
                handleStopRadio();
                setTurns([]);
                setFollowUpChips([]);
                setErrorMsg(null);
                sessionStorage.removeItem(storageKey);
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs text-[#94A3B8] hover:text-white transition-colors"
              title="Clear conversation history"
            >
              <Trash2 className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Clear</span>
            </button>
          )}
        </div>
      </div>

      {/* Conversation Transcript */}
      <div
        ref={scrollContainerRef}
        className={`p-4 sm:p-5 space-y-4 overflow-y-auto ${
          compact ? 'max-h-[380px] min-h-[240px]' : 'max-h-[520px] min-h-[300px]'
        }`}
      >
        {turns.length === 0 && !streaming ? (
          <div className="space-y-4 py-2">
            <div className="p-4 rounded-xl bg-[#081020] border border-[#1E3254] space-y-2">
              <div className="flex items-center gap-2 text-xs font-mono-tabular text-[#F9C846]">
                <Sparkles className="w-3.5 h-3.5" />
                <span>PIT-WALL RADIO CHANNEL OPEN</span>
              </div>
              <p className="text-sm text-[#E6EBF5] leading-relaxed">
                {activeAttempt
                  ? `I have your verified telemetry for "${activeAttempt.examName}" on screen. Ask me why marks were deducted on any question, request a step-by-step mathematical or conceptual walkthrough, clarify teacher annotations, or generate targeted practice questions.`
                  : recentAttempts.length > 0
                  ? `I have access to your ${recentAttempts.length} saved examination debrief${recentAttempts.length === 1 ? '' : 's'}. Ask me to compare past attempts, explain recurring weaknesses, or build a focused study drill.`
                  : `No saved examination reports are loaded yet—I will never invent past scores. You can ask subject-specific conceptual questions now, or open any saved exam debrief for evidence-grounded Q&A.`}
              </p>
            </div>

            <div className="space-y-2">
              <div className="text-xs font-medium text-[#94A3B8]">Suggested Race-Engineer Questions:</div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {displayedChips.map((q, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => void sendQuestion(q)}
                    className="text-left p-3 rounded-lg bg-[#081020] hover:bg-[#102A56]/60 border border-[#1E3254] hover:border-[#2D68BA] text-xs text-[#CBD5E1] hover:text-white transition-colors leading-relaxed"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>
          </div>
        ) : (
          <>
            {turns.map((turn) => (
              <div
                key={turn.id}
                className={`flex flex-col ${turn.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] sm:max-w-[84%] rounded-xl px-4 py-3 text-sm space-y-1.5 ${
                    turn.role === 'user'
                      ? 'bg-[#2D68BA] text-white'
                      : 'bg-[#081020] border border-[#1E3254] text-[#E6EBF5]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-4 text-[10px] font-mono-tabular opacity-75">
                    <span>{turn.role === 'user' ? 'DRIVER' : 'RACE ENGINEER'}</span>
                    <span>
                      {new Date(turn.createdAt).toLocaleTimeString([], {
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                  <div className="space-y-1 text-xs sm:text-sm">
                    {turn.role === 'engineer' ? renderFormattedMessage(turn.content) : <p>{turn.content}</p>}
                  </div>
                  {turn.role === 'engineer' && isSpeechSupported() && (
                    <div className="pt-2 flex items-center justify-end border-t border-[#1E3254]/60">
                      <button
                        type="button"
                        onClick={() => handleToggleSpeakTurn(turn)}
                        className="inline-flex items-center gap-1 text-[11px] text-[#94A3B8] hover:text-[#22D3EE] transition-colors"
                      >
                        {speakingTurnId === turn.id ? (
                          <>
                            <Square className="w-3 h-3 text-[#F9C846]" />
                            Stop Audio
                          </>
                        ) : (
                          <>
                            <Volume2 className="w-3 h-3" />
                            Read Aloud
                          </>
                        )}
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}

            {streaming && (
              <div className="flex flex-col items-start">
                <div className="max-w-[92%] sm:max-w-[84%] rounded-xl px-4 py-3 bg-[#081020] border border-[#2D68BA]/70 text-sm text-[#E6EBF5] space-y-2">
                  <div className="flex items-center gap-2 text-[10px] font-mono-tabular text-[#22D3EE]">
                    <Loader2 className="w-3 h-3 animate-spin" />
                    <span>RACE ENGINEER TRANSMITTING…</span>
                  </div>
                  {streamingText ? (
                    <div className="space-y-1 text-xs sm:text-sm">
                      {renderFormattedMessage(streamingText)}
                    </div>
                  ) : (
                    <p className="text-xs text-[#94A3B8]">
                      Reviewing verified marks, paper evidence, and academic steps…
                    </p>
                  )}
                </div>
              </div>
            )}
          </>
        )}

        {errorMsg && (
          <div
            role="alert"
            className="p-3.5 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex items-start gap-2 min-w-0 flex-1">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
            <button
              type="button"
              onClick={handleRetryLast}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white font-semibold shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Retry
            </button>
          </div>
        )}
      </div>

      {/* Context-Aware Follow-Up Bar when conversation is active */}
      {turns.length > 0 && !streaming && displayedChips.length > 0 && (
        <div className="px-4 py-2.5 bg-[#0A1326]/70 border-t border-[#1E3254] flex items-center gap-2 overflow-x-auto">
          <span className="text-[11px] font-mono-tabular text-[#64748B] shrink-0">Follow-up:</span>
          {displayedChips.slice(0, 3).map((chip, idx) => (
            <button
              key={idx}
              type="button"
              onClick={() => void sendQuestion(chip)}
              className="px-2.5 py-1 rounded-full bg-[#081020] hover:bg-[#102A56] border border-[#1E3254] text-[11px] text-[#CBD5E1] hover:text-white whitespace-nowrap transition-colors shrink-0"
            >
              {chip.length > 68 ? `${chip.slice(0, 66)}…` : chip}
            </button>
          ))}
        </div>
      )}

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void sendQuestion(input);
        }}
        className="p-3.5 sm:p-4 bg-[#0A1326] border-t border-[#1E3254] flex items-end gap-2.5"
      >
        <label htmlFor={`radio-input-${activeAttempt?.attemptId || 'global'}`} className="sr-only">
          Ask Engineer’s Radio a question
        </label>
        <textarea
          id={`radio-input-${activeAttempt?.attemptId || 'global'}`}
          rows={1}
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void sendQuestion(input);
            }
          }}
          placeholder={
            activeAttempt
              ? `Ask about ${activeAttempt.examName}, lost marks, step-by-step solutions, or practice drills…`
              : 'Ask your Academic Race Engineer about exam strategy, solutions, or past trends…'
          }
          className="flex-1 resize-none px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white placeholder-[#64748B] focus:border-[#3B82F6] focus:outline-none max-h-32"
        />

        <div className="flex items-center gap-1.5 shrink-0">
          {isRadioActive && (
            <button
              type="button"
              onClick={handleStopRadio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-lg bg-[#F9C846] hover:bg-[#FBD46D] text-[#081020] text-xs font-bold transition-colors"
            >
              <Square className="w-3.5 h-3.5 fill-current" />
              Stop Radio
            </button>
          )}
          {!streaming && (
            <>
              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={handleRetryLast}
                  title="Regenerate last response"
                  aria-label="Retry last question"
                  className="p-2.5 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-[#94A3B8] hover:text-white transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                </button>
              )}
              <button
                type="submit"
                disabled={!input.trim()}
                className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs sm:text-sm font-semibold transition-colors disabled:opacity-40"
              >
                <Send className="w-4 h-4" />
                <span className="hidden sm:inline">Transmit</span>
              </button>
            </>
          )}
        </div>
      </form>
    </section>
  );
}
