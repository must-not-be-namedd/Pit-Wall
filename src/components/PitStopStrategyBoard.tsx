import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Flame,
  Gauge,
  Radio,
  Sparkles,
  Timer,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import type { HydratedExamAttempt, PitStopStrategyRecord } from '../../shared/types';
import { useSound } from '../context/SoundContext';
import { speakBoxBoxCallout, triggerPitWallSound } from '../lib/soundEngine';

type PitPhase = 'idle' | 'calling' | 'pitting' | 'green_release';
type WheelCorner = 'FL' | 'FR' | 'RL' | 'RR';

interface CompoundSpec {
  code: 'S' | 'M' | 'H';
  label: string;
  ring: string;
  badgeBg: string;
  text: string;
  impactLabel: string;
}

function getCompoundForPriority(index: number): CompoundSpec {
  if (index === 0) {
    return {
      code: 'S',
      label: 'SOFT · P1',
      ring: '#F9C846',
      badgeBg: 'bg-[#F9C846]/12 border-[#F9C846]/50',
      text: 'text-[#F9C846]',
      impactLabel: 'HIGH GAIN',
    };
  }
  if (index === 1) {
    return {
      code: 'M',
      label: 'MEDIUM · P2',
      ring: '#22D3EE',
      badgeBg: 'bg-[#22D3EE]/12 border-[#22D3EE]/45',
      text: 'text-[#22D3EE]',
      impactLabel: 'CORE FIX',
    };
  }
  return {
    code: 'H',
    label: `HARD · P${index + 1}`,
    ring: '#3B82F6',
    badgeBg: 'bg-[#3B82F6]/12 border-[#3B82F6]/45',
    text: 'text-[#60A5FA]',
    impactLabel: 'STINT PACE',
  };
}

function extractCompactBadges(st: PitStopStrategyRecord): {
  repTag: string | null;
  pageTag: string | null;
  shortAction: string;
} {
  const repMatch = st.practiceActivity?.match(/\b(\d+)\s*(questions?|numericals?|problems?|fractions?|drills?|sums?|reps?|exercises?|minutes?|mins?)/i);
  const repTag = repMatch ? `${repMatch[1]} ${repMatch[2].toUpperCase()}` : null;

  const pageMatch = (st.supportingEvidence || st.reason || '').match(/Page\s+\d+/i);
  const pageTag = pageMatch ? pageMatch[0].toUpperCase() : null;

  const rawAction = (st.action || st.title).trim();
  const firstSentence = rawAction.split(/(?<=[.!?])\s+/)[0] || rawAction;
  const shortAction = firstSentence.length > 108 ? `${firstSentence.slice(0, 105).trim()}…` : firstSentence;

  return { repTag, pageTag, shortAction };
}

function TyreCompoundIcon({
  compound,
  completed,
  spinning,
}: {
  compound: CompoundSpec;
  completed: boolean;
  spinning: boolean;
}) {
  const strokeColor = completed ? '#00A9A5' : compound.ring;
  return (
    <motion.div
      animate={spinning ? { rotate: 360 } : { rotate: 0 }}
      transition={spinning ? { duration: 0.45, ease: 'easeOut' } : { duration: 0.2 }}
      className="relative w-12 h-12 shrink-0 flex items-center justify-center"
    >
      <svg viewBox="0 0 48 48" className="w-12 h-12" aria-hidden="true">
        <circle cx="24" cy="24" r="21" fill="#070E1C" stroke="#1E3254" strokeWidth="2.5" />
        <circle
          cx="24"
          cy="24"
          r="15.5"
          fill="none"
          stroke={strokeColor}
          strokeWidth="3.2"
          strokeDasharray={completed ? '98 0' : '24 6'}
          strokeLinecap="round"
        />
        <circle cx="24" cy="24" r="8.5" fill="#0E1A30" stroke="#475569" strokeWidth="1.2" />
      </svg>
      <span
        className={`absolute font-display text-xs font-bold ${
          completed ? 'text-[#00A9A5]' : compound.text
        }`}
      >
        {completed ? '✓' : compound.code}
      </span>
    </motion.div>
  );
}

function PitBoxCarGraphic({
  phase,
  lockedWheels,
  activeWheel,
  progressRatio,
}: {
  phase: PitPhase;
  lockedWheels: Record<WheelCorner, boolean>;
  activeWheel: WheelCorner | null;
  progressRatio: number;
}) {
  const shouldReduceMotion = useReducedMotion();

  const carOffsetX =
    phase === 'calling'
      ? -28
      : phase === 'pitting'
      ? 0
      : phase === 'green_release'
      ? 38
      : 0;

  const corners: Array<{ id: WheelCorner; x: number; y: number; labelX: number; labelY: number }> = [
    { id: 'FL', x: 184, y: 24, labelX: 184, labelY: 14 },
    { id: 'FR', x: 184, y: 78, labelX: 184, labelY: 102 },
    { id: 'RL', x: 88, y: 24, labelX: 88, labelY: 14 },
    { id: 'RR', x: 88, y: 78, labelX: 88, labelY: 102 },
  ];

  return (
    <div className="relative rounded-xl bg-[#070E1C] border border-[#1E3254] px-3 py-2 overflow-hidden">
      {/* Pit Box floor stripes */}
      <svg viewBox="0 0 280 112" className="w-full h-24 sm:h-28" role="img" aria-label="Pit-box top-down car telemetry">
        {/* Pit lane boundary markings */}
        <rect x="44" y="18" width="190" height="76" rx="8" fill="none" stroke="#1E3254" strokeDasharray="6 4" strokeWidth="1.5" />
        <line x1="234" y1="10" x2="234" y2="102" stroke={phase === 'green_release' ? '#00A9A5' : '#F9C846'} strokeWidth="2.5" strokeOpacity="0.8" />
        <line x1="16" y1="56" x2="264" y2="56" stroke="#1E3254" strokeWidth="1" strokeDasharray="3 5" />

        {/* Pit-lane directional chevrons */}
        {[246, 256, 266].map((cx, i) => (
          <path
            key={cx}
            d={`M ${cx - 4} 50 L ${cx + 2} 56 L ${cx - 4} 62`}
            fill="none"
            stroke={phase === 'green_release' ? '#00A9A5' : '#2D68BA'}
            strokeWidth="2"
            strokeOpacity={phase === 'green_release' ? 1 : 0.35 + i * 0.18}
          />
        ))}

        {/* Animated Top-Down Formula 1 Car */}
        <motion.g
          animate={shouldReduceMotion ? undefined : { x: carOffsetX }}
          transition={{ type: 'spring', stiffness: 160, damping: 18 }}
        >
          {/* Rear Wing */}
          <rect x="52" y="34" width="12" height="44" rx="2" fill="#162238" stroke="#3B82F6" strokeWidth="1.2" />
          {/* Diffuser & Floor */}
          <path d="M 66 36 L 196 36 L 214 48 L 214 64 L 196 76 L 66 76 Z" fill="#0E1A30" stroke="#2D68BA" strokeWidth="1.2" />
          {/* Sidepods */}
          <rect x="102" y="35" width="54" height="12" rx="4" fill="#12213C" stroke="#22D3EE" strokeWidth="1" strokeOpacity="0.65" />
          <rect x="102" y="65" width="54" height="12" rx="4" fill="#12213C" stroke="#22D3EE" strokeWidth="1" strokeOpacity="0.65" />
          {/* Monocoque & Nose */}
          <path d="M 74 47 L 196 47 L 222 52 L 222 60 L 196 65 L 74 65 Z" fill="#162744" stroke="#CBD5E1" strokeWidth="1" strokeOpacity="0.55" />
          {/* Cockpit & Helmet */}
          <ellipse cx="136" cy="56" rx="14" ry="6.5" fill="#070E1C" stroke="#94A3B8" strokeWidth="1" />
          <circle cx="133" cy="56" r="4.5" fill="#F9C846" />
          {/* Front Wing */}
          <path d="M 214 29 L 226 33 L 226 79 L 214 83 Z" fill="#162238" stroke="#F9C846" strokeWidth="1.4" />

          {/* 4 Wheel Stations + Pneumatic Wheel-Gun Flash */}
          {corners.map((c) => {
            const locked = lockedWheels[c.id];
            const firing = activeWheel === c.id;
            const wheelStroke = firing ? '#F9C846' : locked ? '#00A9A5' : '#475569';
            return (
              <g key={c.id}>
                {/* Suspension arms */}
                <line x1={c.x} y1={c.y + 5} x2={c.x} y2={56} stroke="#475569" strokeWidth="1.5" />
                {/* Tyre */}
                <rect
                  x={c.x - 12}
                  y={c.y}
                  width="24"
                  height="10"
                  rx="3"
                  fill="#090D16"
                  stroke={wheelStroke}
                  strokeWidth={firing ? '2.4' : '1.6'}
                />
                {/* Pneumatic gun spark burst */}
                {firing && (
                  <motion.circle
                    cx={c.x}
                    cy={c.y + 5}
                    r="12"
                    fill="none"
                    stroke="#F9C846"
                    strokeWidth="2"
                    initial={{ scale: 0.5, opacity: 1 }}
                    animate={{ scale: 1.6, opacity: 0 }}
                    transition={{ duration: 0.32 }}
                  />
                )}
                <text
                  x={c.labelX}
                  y={c.labelY}
                  textAnchor="middle"
                  fontSize="7.5"
                  fontFamily="JetBrains Mono, monospace"
                  fill={firing ? '#F9C846' : locked ? '#22D3EE' : '#64748B'}
                >
                  {c.id}
                </text>
              </g>
            );
          })}
        </motion.g>
      </svg>

      {/* Bottom progress telemetry filament */}
      <div className="h-1 w-full bg-[#0E1A30] rounded-full overflow-hidden mt-1">
        <motion.div
          className="h-full rounded-full bg-gradient-to-r from-[#2D68BA] via-[#22D3EE] to-[#00A9A5]"
          initial={false}
          animate={{ width: `${Math.round(progressRatio * 100)}%` }}
          transition={{ duration: 0.35 }}
        />
      </div>
    </div>
  );
}

export function PitStopStrategyBoard({
  attempt,
  onToggleStrategy,
  onOpenRadio,
}: {
  attempt: HydratedExamAttempt;
  onToggleStrategy: (strategyId: string, completed: boolean) => Promise<void>;
  onOpenRadio: () => void;
}) {
  const { soundEnabled, volume, setSoundEnabled } = useSound();
  const shouldReduceMotion = useReducedMotion();

  const [busyId, setBusyId] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [spinningId, setSpinningId] = useState<string | null>(null);

  // Interactive "BOX! BOX! BOX!" Pit-Stop Sequence State
  const [pitPhase, setPitPhase] = useState<PitPhase>('idle');
  const [gantryLights, setGantryLights] = useState<number>(0);
  const [activeWheel, setActiveWheel] = useState<WheelCorner | null>(null);
  const [stopClockMs, setStopClockMs] = useState<number>(0);
  const [lastStopSec, setLastStopSec] = useState<string | null>(null);
  const [pitBanner, setPitBanner] = useState<string | null>(null);

  const timersRef = useRef<number[]>([]);
  const clockIntervalRef = useRef<number | null>(null);

  const total = attempt.strategies.length;
  const completedCount = attempt.strategies.filter((s) => s.completed).length;
  const progressRatio = total > 0 ? completedCount / total : 0;
  const allCompleted = total > 0 && completedCount === total;

  // Map strategy completion onto the 4 wheels (or live sequence during pit simulation)
  const [simWheels, setSimWheels] = useState<Record<WheelCorner, boolean>>({
    FL: false,
    FR: false,
    RL: false,
    RR: false,
  });

  const derivedWheels: Record<WheelCorner, boolean> =
    pitPhase !== 'idle'
      ? simWheels
      : {
          FL: progressRatio >= 0.25,
          FR: progressRatio >= 0.5,
          RL: progressRatio >= 0.75,
          RR: progressRatio >= 1,
        };

  const clearPitTimers = () => {
    for (const id of timersRef.current) window.clearTimeout(id);
    timersRef.current = [];
    if (clockIntervalRef.current !== null) {
      window.clearInterval(clockIntervalRef.current);
      clockIntervalRef.current = null;
    }
  };

  useEffect(() => {
    return () => clearPitTimers();
  }, []);

  const triggerPitStopSequence = (reasonLabel?: string) => {
    clearPitTimers();

    // Explicit click on BOX BOX BOX enables pit audio if not already active so user hears the experience!
    const useAudio = true;
    const effVol = volume > 0.05 ? volume : 0.85;
    if (!soundEnabled) {
      setSoundEnabled(true, { playPreview: false });
    }

    setPitPhase('calling');
    setGantryLights(1);
    setSimWheels({ FL: false, FR: false, RL: false, RR: false });
    setActiveWheel(null);
    setStopClockMs(0);
    setPitBanner(reasonLabel || 'BOX! BOX! BOX! — ENTERING PIT LANE');

    triggerPitWallSound('box_box_call', { enabled: useAudio, volume: effVol, forcePreview: true });
    speakBoxBoxCallout({ enabled: useAudio, volume: effVol, text: 'Box, box, box! Pit now.' });

    const startTs = performance.now();
    clockIntervalRef.current = window.setInterval(() => {
      setStopClockMs(Math.round(performance.now() - startTs));
    }, 35);

    const schedule = (ms: number, fn: () => void) => {
      timersRef.current.push(window.setTimeout(fn, ms));
    };

    schedule(320, () => {
      setPitPhase('pitting');
      setGantryLights(2);
      setPitBanner('CAR ON JACKS — WHEEL GUNS ENGAGED');
    });

    const wheelOrder: Array<{ corner: WheelCorner; at: number; light: number }> = [
      { corner: 'FL', at: 620, light: 2 },
      { corner: 'FR', at: 960, light: 3 },
      { corner: 'RL', at: 1300, light: 4 },
      { corner: 'RR', at: 1640, light: 5 },
    ];

    wheelOrder.forEach(({ corner, at, light }) => {
      schedule(at, () => {
        setActiveWheel(corner);
        setGantryLights(light);
        setSimWheels((prev) => ({ ...prev, [corner]: true }));
        triggerPitWallSound('wheel_gun', { enabled: useAudio, volume: effVol, forcePreview: true });
      });
    });

    schedule(2050, () => {
      if (clockIntervalRef.current !== null) {
        window.clearInterval(clockIntervalRef.current);
        clockIntervalRef.current = null;
      }
      const finalSec = ((performance.now() - startTs) / 1000).toFixed(2);
      setLastStopSec(finalSec);
      setActiveWheel(null);
      setPitPhase('green_release');
      setPitBanner(`GREEN LIGHT — ${finalSec}s PIT STOP! PUSH OUT!`);
      triggerPitWallSound('pit_release', { enabled: useAudio, volume: effVol, forcePreview: true });
    });

    schedule(3800, () => {
      setPitPhase('idle');
      setGantryLights(0);
    });
  };

  const handleToggleDrill = async (st: PitStopStrategyRecord) => {
    const nextCompleted = !st.completed;
    setBusyId(st.strategyId);
    if (nextCompleted) {
      setSpinningId(st.strategyId);
      window.setTimeout(() => setSpinningId(null), 500);
    }

    try {
      await onToggleStrategy(st.strategyId, nextCompleted);
      if (nextCompleted) {
        const willFinishAll = completedCount + 1 >= total;
        if (willFinishAll) {
          triggerPitStopSequence('ALL DRILLS LOCKED — GREEN LIGHT EXIT!');
        } else {
          triggerPitWallSound('wheel_gun', { enabled: soundEnabled, volume, forcePreview: true });
          setPitBanner(`STATION LOCKED ✓ (${completedCount + 1}/${total})`);
        }
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Interactive F1 Pit-Lane Gantry & BOX! BOX! BOX! Control Deck */}
      <section className="pitwall-carbon-weave border border-[#1E3254] rounded-2xl p-4 sm:p-5 space-y-4 overflow-hidden relative">
        {/* Top Row: Gantry 5-Lights + Stopwatch + BOX BOX Trigger */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {/* 5-Light Overhead Pit Gantry */}
            <div
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060C18] border border-[#1E3254]"
              aria-label="Pit gantry lights"
            >
              {[1, 2, 3, 4, 5].map((idx) => {
                const isGreen = pitPhase === 'green_release' || (pitPhase === 'idle' && allCompleted);
                const isLitAmber = pitPhase !== 'idle' && !isGreen && gantryLights >= idx;
                const isProgressLit =
                  pitPhase === 'idle' && !allCompleted && idx <= Math.round(progressRatio * 5);
                return (
                  <span
                    key={idx}
                    className={`w-3 h-3 rounded-full border transition-all duration-150 ${
                      isGreen
                        ? 'bg-[#00A9A5] border-[#22D3EE] shadow-[0_0_10px_#00A9A5]'
                        : isLitAmber
                        ? 'bg-[#F9C846] border-[#FDE68A] shadow-[0_0_10px_#F9C846]'
                        : isProgressLit
                        ? 'bg-[#3B82F6] border-[#60A5FA] shadow-[0_0_6px_#3B82F6]'
                        : 'bg-[#0F1B33] border-[#1E3254]'
                    }`}
                  />
                );
              })}
            </div>

            <div>
              <div className="font-display text-xs sm:text-sm font-bold tracking-wider text-white flex items-center gap-2">
                <span>PIT-STOP TELEMETRY</span>
                <span className="font-mono-tabular text-[11px] px-2 py-0.5 rounded bg-[#102A56] border border-[#2D68BA]/50 text-[#22D3EE]">
                  {completedCount}/{total} LOCKED
                </span>
              </div>
              <div className="text-[11px] font-mono-tabular text-[#F9C846] mt-0.5">
                {pitBanner ||
                  (allCompleted
                    ? 'ALL STATIONS GREEN · READY FOR NEXT QUALIFYING LAP'
                    : `${attempt.subject.toUpperCase()} · HIT BOX BOX TO RUN PIT SEQUENCE`)}
              </div>
            </div>
          </div>

          {/* Right Controls: Live Stopwatch + Audio Toggle + BOX BOX Button */}
          <div className="flex flex-wrap items-center gap-2">
            {/* Digital Pit Stopwatch */}
            <div className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#060C18] border border-[#1E3254] font-mono-tabular text-xs">
              <Timer className="w-3.5 h-3.5 text-[#22D3EE]" />
              <span className={pitPhase === 'green_release' ? 'text-[#00A9A5] font-bold' : 'text-white font-semibold'}>
                {pitPhase === 'calling' || pitPhase === 'pitting'
                  ? `${(stopClockMs / 1000).toFixed(2)}s`
                  : lastStopSec
                  ? `${lastStopSec}s`
                  : '0.00s'}
              </span>
            </div>

            <button
              type="button"
              data-sfx="none"
              onClick={() => setSoundEnabled(!soundEnabled, { playPreview: false })}
              title={soundEnabled ? 'Mute pit-stop SFX' : 'Enable pit-stop SFX'}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                soundEnabled
                  ? 'bg-[#102A56] border-[#22D3EE]/50 text-[#22D3EE]'
                  : 'bg-[#081020] border-[#1E3254] text-[#94A3B8] hover:text-white'
              }`}
            >
              {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{soundEnabled ? 'SFX' : 'Muted'}</span>
            </button>

            <motion.button
              type="button"
              whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
              whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
              onClick={() => triggerPitStopSequence()}
              disabled={pitPhase === 'calling' || pitPhase === 'pitting'}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#F9C846] hover:bg-[#FBD46D] disabled:opacity-60 text-[#081020] font-display text-xs font-bold tracking-wider shadow-[0_0_20px_rgba(249,200,70,0.25)] transition-colors"
            >
              <Zap className="w-3.5 h-3.5 fill-current" />
              {pitPhase === 'pitting' ? 'PITTING…' : 'BOX! BOX! BOX!'}
            </motion.button>

            <button
              type="button"
              onClick={onOpenRadio}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-semibold text-[#22D3EE]"
            >
              <Radio className="w-3.5 h-3.5" />
              Radio
            </button>
          </div>
        </div>

        {/* Visual Pit-Box Car Graphic + Live Station Indicators */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
          <div className="lg:col-span-8">
            <PitBoxCarGraphic
              phase={pitPhase}
              lockedWheels={derivedWheels}
              activeWheel={activeWheel}
              progressRatio={progressRatio}
            />
          </div>
          <div className="lg:col-span-4 grid grid-cols-2 gap-2.5">
            <div className="rounded-xl bg-[#081020] border border-[#1E3254] p-3">
              <div className="text-[10px] font-mono-tabular text-[#64748B] flex items-center gap-1">
                <Gauge className="w-3 h-3 text-[#22D3EE]" />
                EXECUTION
              </div>
              <div className="font-display text-xl font-bold text-white mt-1 tabular-nums">
                {Math.round(progressRatio * 100)}%
              </div>
            </div>
            <div className="rounded-xl bg-[#081020] border border-[#1E3254] p-3">
              <div className="text-[10px] font-mono-tabular text-[#64748B] flex items-center gap-1">
                <Flame className="w-3 h-3 text-[#F9C846]" />
                NEXT STINT
              </div>
              <div className="font-display text-sm font-bold text-[#F9C846] mt-1.5 truncate">
                {allCompleted ? 'RACE READY' : `${total - completedCount} LEFT`}
              </div>
            </div>
            <div className="col-span-2 rounded-xl bg-[#081020] border border-[#1E3254] px-3 py-2 flex items-center justify-between text-[11px] font-mono-tabular">
              <span className="text-[#94A3B8]">PIT CREW STATUS</span>
              <span
                className={
                  pitPhase === 'green_release' || allCompleted
                    ? 'text-[#00A9A5] font-bold'
                    : pitPhase === 'pitting'
                    ? 'text-[#F9C846] font-bold'
                    : 'text-[#22D3EE]'
                }
              >
                {pitPhase === 'green_release'
                  ? 'GREEN RELEASE'
                  : pitPhase === 'pitting'
                  ? 'TORQUING NUTS'
                  : allCompleted
                  ? 'ALL LOCKED ✓'
                  : 'STANDING BY'}
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Graphical, Low-Word Strategy Grid */}
      {attempt.strategies.length === 0 ? (
        <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-8 text-center text-sm text-[#94A3B8]">
          No Pit-Stop strategies generated for this attempt.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {attempt.strategies.map((st, idx) => {
            const compound = getCompoundForPriority(idx);
            const { repTag, pageTag, shortAction } = extractCompactBadges(st);
            const isExpanded = expandedId === st.strategyId;

            return (
              <motion.div
                key={st.strategyId}
                layout={!shouldReduceMotion}
                className={`rounded-2xl border p-4 sm:p-5 flex flex-col justify-between gap-4 transition-colors ${
                  st.completed
                    ? 'bg-[#091527] border-[#00A9A5]/55'
                    : 'bg-[#0E1A30] border-[#1E3254] hover:border-[#2D68BA]'
                }`}
              >
                {/* Header: Tyre Compound Icon + Concise Title + Badges */}
                <div className="flex items-start gap-3.5">
                  <TyreCompoundIcon
                    compound={compound}
                    completed={st.completed}
                    spinning={spinningId === st.strategyId}
                  />

                  <div className="flex-1 min-w-0 space-y-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`px-2 py-0.5 rounded-full border text-[10px] font-mono-tabular font-semibold ${
                          st.completed
                            ? 'bg-[#00A9A5]/15 border-[#00A9A5]/50 text-[#00A9A5]'
                            : `${compound.badgeBg} ${compound.text}`
                        }`}
                      >
                        {st.completed ? 'BOXED ✓' : compound.label}
                      </span>
                      {repTag && (
                        <span className="px-2 py-0.5 rounded-full bg-[#081020] border border-[#1E3254] text-[10px] font-mono-tabular text-[#CBD5E1]">
                          {repTag}
                        </span>
                      )}
                      {pageTag && (
                        <span className="px-2 py-0.5 rounded-full bg-[#081020] border border-[#1E3254] text-[10px] font-mono-tabular text-[#94A3B8]">
                          {pageTag}
                        </span>
                      )}
                    </div>

                    <h4
                      className={`font-display text-sm sm:text-base font-bold leading-snug ${
                        st.completed ? 'line-through text-[#64748B]' : 'text-white'
                      }`}
                    >
                      {st.title}
                    </h4>

                    <p className="text-xs text-[#CBD5E1] leading-relaxed">{shortAction}</p>
                  </div>
                </div>

                {/* Action Footer: Tactile BOX NOW Button + Collapsible Telemetry Detail */}
                <div className="space-y-3 pt-2 border-t border-[#1E3254]/80">
                  <div className="flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedId(isExpanded ? null : st.strategyId)}
                      className="inline-flex items-center gap-1 text-[11px] font-mono-tabular text-[#94A3B8] hover:text-[#22D3EE] transition-colors"
                    >
                      <Wrench className="w-3 h-3" />
                      <span>{isExpanded ? 'Hide Telemetry' : 'Drill Telemetry'}</span>
                      {isExpanded ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
                    </button>

                    <motion.button
                      type="button"
                      whileTap={shouldReduceMotion ? undefined : { scale: 0.94 }}
                      disabled={busyId === st.strategyId}
                      onClick={() => void handleToggleDrill(st)}
                      className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-xs font-display font-bold tracking-wide border transition-colors ${
                        st.completed
                          ? 'bg-[#00A9A5]/15 border-[#00A9A5] text-[#00A9A5] hover:bg-[#00A9A5]/25'
                          : 'bg-[#102A56] hover:bg-[#2D68BA] border-[#2D68BA] text-white'
                      }`}
                    >
                      {st.completed ? (
                        <>
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          LOCKED
                        </>
                      ) : (
                        <>
                          <Sparkles className="w-3.5 h-3.5 text-[#F9C846]" />
                          BOX &amp; COMPLETE
                        </>
                      )}
                    </motion.button>
                  </div>

                  {/* Expandable Evidence & Target Details (Zero data lost, hidden by default for clarity) */}
                  <AnimatePresence initial={false}>
                    {isExpanded && (
                      <motion.div
                        initial={shouldReduceMotion ? false : { opacity: 0, height: 0 }}
                        animate={{ opacity: 1, height: 'auto' }}
                        exit={shouldReduceMotion ? undefined : { opacity: 0, height: 0 }}
                        className="overflow-hidden"
                      >
                        <div className="rounded-xl bg-[#081020] border border-[#1E3254] p-3.5 space-y-2 text-xs">
                          <div>
                            <span className="font-mono-tabular text-[10px] text-[#22D3EE] uppercase">Target Drill · </span>
                            <span className="text-[#E6EBF5]">{st.practiceActivity}</span>
                          </div>
                          <div>
                            <span className="font-mono-tabular text-[10px] text-[#F9C846] uppercase">Lap Gain · </span>
                            <span className="text-[#CBD5E1]">{st.expectedOutcome}</span>
                          </div>
                          <div>
                            <span className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">Why · </span>
                            <span className="text-[#94A3B8]">{st.reason}</span>
                          </div>
                          {st.supportingEvidence && (
                            <div className="pt-1.5 border-t border-[#1E3254] font-mono-tabular text-[11px] text-[#64748B]">
                              Ref: {st.supportingEvidence}
                            </div>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            );
          })}
        </div>
      )}
    </div>
  );
}
