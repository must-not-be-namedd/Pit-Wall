import React, { useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  FilePlus2,
  History,
  Radio,
  Settings,
  TrendingUp,
  Volume2,
  VolumeX,
  Wrench,
  Zap,
} from 'lucide-react';
import type { SavedExamAttempt, UserProfile } from '../../shared/types';
import { useSound } from '../context/SoundContext';
import type { SoundCueType } from '../lib/soundEngine';
import type { AppRoute } from './AppShell';
import { AnimatedTelemetryValue } from './MotorsportMotifs';

interface WheelControlSpec {
  id: string;
  code: string;
  label: string;
  sublabel: string;
  detail: string;
  ringColor: string;
  glowClass: string;
  icon: React.ComponentType<{ className?: string }>;
  onTrigger: () => void;
}

export function SteeringWheelDashboard({
  greeting,
  firstName,
  profile,
  totalAnalyses,
  avgPct,
  scoredCount,
  activeDays,
  latestAttempt,
  onNavigate,
  onOpenAttempt,
}: {
  greeting: string;
  firstName: string;
  profile: UserProfile | null;
  totalAnalyses: number;
  avgPct: number | null;
  scoredCount: number;
  activeDays: number;
  latestAttempt: SavedExamAttempt | null;
  onNavigate: (route: AppRoute) => void;
  onOpenAttempt: (attemptId: string, tab?: 'overview' | 'mistakes' | 'strategy' | 'radio') => void;
}) {
  const { soundEnabled, setSoundEnabled, playCue } = useSound();
  const shouldReduceMotion = useReducedMotion();
  const [hoveredInfo, setHoveredInfo] = useState<string | null>(null);

  const fire = (fn: () => void, cue: SoundCueType = 'steering_click') => {
    playCue(cue);
    fn();
  };

  const leftControls: WheelControlSpec[] = [
    {
      id: 'analyse',
      code: 'NEW LAP',
      label: 'Analyse New Exam',
      sublabel: 'PDF / Photos / Manual',
      detail: 'Upload marked papers (large PDFs or photos) or log manual marks',
      ringColor: '#F9C846',
      glowClass: 'border-[#F9C846]/70 shadow-[0_0_14px_rgba(249,200,70,0.2)]',
      icon: FilePlus2,
      onTrigger: () => fire(() => onNavigate('exam_setup'), 'engine_start'),
    },
    {
      id: 'history',
      code: 'HISTORY',
      label: 'Race History',
      sublabel: `${totalAnalyses} Saved`,
      detail: 'Review past exam debriefs, evidence, and saved scores',
      ringColor: '#3B82F6',
      glowClass: 'border-[#3B82F6]/65 shadow-[0_0_14px_rgba(59,130,246,0.2)]',
      icon: History,
      onTrigger: () => fire(() => onNavigate('history')),
    },
    {
      id: 'progress',
      code: 'TELEM',
      label: 'Your Progress',
      sublabel: '3D Car & Trends',
      detail: 'Inspect 3D car telemetry, verified trends & recurring mistake patterns',
      ringColor: '#00A9A5',
      glowClass: 'border-[#00A9A5]/65 shadow-[0_0_14px_rgba(0,169,165,0.2)]',
      icon: TrendingUp,
      onTrigger: () => fire(() => onNavigate('progress')),
    },
  ];

  const rightControls: WheelControlSpec[] = [
    {
      id: 'radio',
      code: 'RADIO',
      label: 'Engineer’s Radio',
      sublabel: 'AI Race Engineer',
      detail: 'Open Engineer’s Radio for live Q&A grounded in your papers',
      ringColor: '#22D3EE',
      glowClass: 'border-[#22D3EE]/70 shadow-[0_0_14px_rgba(34,211,238,0.2)]',
      icon: Radio,
      onTrigger: () =>
        fire(() => {
          if (latestAttempt) {
            onOpenAttempt(latestAttempt.attemptId, 'radio');
          } else {
            onNavigate('engineers_radio');
          }
        }, 'radio_ptt'),
    },
    {
      id: 'pitstop',
      code: 'BOX BOX',
      label: 'Pit-Stop Plan',
      sublabel: latestAttempt ? latestAttempt.subject : 'Action Plan',
      detail: latestAttempt
        ? `Open action plan for ${latestAttempt.subject}`
        : 'Generated from your first evaluated paper',
      ringColor: '#F9C846',
      glowClass: 'border-[#F9C846]/60 shadow-[0_0_14px_rgba(249,200,70,0.18)]',
      icon: Wrench,
      onTrigger: () =>
        fire(() => {
          if (latestAttempt) {
            onOpenAttempt(latestAttempt.attemptId, 'strategy');
          } else {
            onNavigate('exam_setup');
          }
        }, 'box_box_call'),
    },
    {
      id: 'settings',
      code: 'SETUP',
      label: 'Profile & Prefs',
      sublabel: profile ? profile.board : 'Settings',
      detail: 'Student profile, board, audio & privacy controls',
      ringColor: '#94A3B8',
      glowClass: 'border-[#64748B]/60',
      icon: Settings,
      onTrigger: () => fire(() => onNavigate('settings')),
    },
  ];

  // 15 subtle shift-light LEDs across the steering wheel brow (restrained Pit Wall palette)
  const litLeds = Math.min(15, Math.max(3, totalAnalyses * 3 + activeDays * 2));
  const defaultTicker =
    totalAnalyses === 0
      ? 'GRID READY · Upload a marked paper or log manual marks for Lap 1'
      : `${totalAnalyses} saved exam debrief${totalAnalyses === 1 ? '' : 's'} · Ready for next lap or radio check-in`;

  const renderControlButton = (ctrl: WheelControlSpec, align: 'left' | 'right') => {
    const Icon = ctrl.icon;
    return (
      <motion.button
        key={ctrl.id}
        type="button"
        whileHover={shouldReduceMotion ? undefined : { scale: 1.03 }}
        whileTap={shouldReduceMotion ? undefined : { scale: 0.96 }}
        onMouseEnter={() => setHoveredInfo(`${ctrl.label.toUpperCase()} ▸ ${ctrl.detail}`)}
        onMouseLeave={() => setHoveredInfo(null)}
        onFocus={() => setHoveredInfo(`${ctrl.label.toUpperCase()} ▸ ${ctrl.detail}`)}
        onBlur={() => setHoveredInfo(null)}
        onClick={ctrl.onTrigger}
        className={`group w-full flex items-center gap-3 p-2.5 sm:p-3 rounded-2xl bg-[#070E1C]/95 hover:bg-[#0F1E3A] border transition-colors ${ctrl.glowClass} ${
          align === 'right' ? 'flex-row-reverse text-right' : 'text-left'
        }`}
      >
        {/* Tactile illuminated circular F1 cockpit push-button */}
        <div
          className="w-11 h-11 rounded-full bg-[#0E1A30] border-2 flex items-center justify-center shrink-0 transition-transform group-hover:scale-105"
          style={{
            borderColor: ctrl.ringColor,
            boxShadow: `inset 0 0 12px ${ctrl.ringColor}33`,
          }}
        >
          <Icon className="w-4 h-4 text-white" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-mono-tabular text-[10px] tracking-widest text-[#94A3B8] uppercase">
            {ctrl.code}
          </div>
          <div className="font-display text-xs sm:text-sm font-bold text-white truncate">
            {ctrl.label}
          </div>
          <div className="text-[11px] text-[#64748B] truncate">{ctrl.sublabel}</div>
        </div>
      </motion.button>
    );
  };

  return (
    <section aria-label="Pit Wall F1 Steering Wheel Control Panel" className="relative">
      {/* Subtle Cockpit Halo Silhouette */}
      <div className="relative mx-auto max-w-5xl">
        {/* Top Shift-Paddle Ears (Left & Right behind wheel brow) */}
        <div className="hidden md:flex items-center justify-between px-16 -mb-3 pointer-events-none">
          <div className="w-24 h-6 rounded-t-xl bg-[#111C33] border-t border-x border-[#1E3254]" />
          <div className="w-24 h-6 rounded-t-xl bg-[#111C33] border-t border-x border-[#1E3254]" />
        </div>

        {/* Sculpted Carbon-Fiber Steering Wheel Chassis */}
        <div className="pitwall-carbon-weave relative rounded-[2rem] sm:rounded-[2.75rem] border-2 border-[#23375A] shadow-[0_24px_60px_rgba(2,6,23,0.85)] p-4 sm:p-6 lg:p-7 overflow-hidden">
          {/* Metallic rim highlight */}
          <div className="pointer-events-none absolute inset-x-10 top-0 h-px bg-gradient-to-r from-transparent via-[#64748B]/60 to-transparent" />
          <div className="pointer-events-none absolute inset-x-16 bottom-0 h-px bg-gradient-to-r from-transparent via-[#2D68BA]/50 to-transparent" />

          {/* TOP BROW: Class/Board Badge + 15-LED Shift Bar + Greeting */}
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 mb-4 border-b border-[#1E3254]/80">
            <div className="flex items-center gap-2">
              <span className="inline-block w-2 h-2 rounded-full bg-[#22D3EE] shadow-[0_0_8px_#22D3EE]" />
              <span className="font-mono-tabular text-xs font-semibold text-[#22D3EE]">
                {profile
                  ? `${profile.classLevel} · ${profile.board}${profile.goal ? ` · ${profile.goal}` : ''}`
                  : 'RACE CONTROL'}
              </span>
            </div>

            {/* 15 Recessed RPM / Readiness LEDs (Restrained Steel-Blue -> Cyan -> Racing Yellow) */}
            <div
              className="hidden sm:flex items-center gap-1 px-3 py-1.5 rounded-full bg-[#060C18] border border-[#1E3254]"
              aria-hidden="true"
            >
              {Array.from({ length: 15 }, (_, i) => {
                const active = i < litLeds;
                const colorClass = !active
                  ? 'bg-[#101C33]'
                  : i < 5
                  ? 'bg-[#3B82F6] shadow-[0_0_6px_#3B82F6]'
                  : i < 10
                  ? 'bg-[#00A9A5] shadow-[0_0_6px_#00A9A5]'
                  : 'bg-[#F9C846] shadow-[0_0_6px_#F9C846]';
                return <span key={i} className={`w-2 h-2 rounded-full transition-colors ${colorClass}`} />;
              })}
            </div>

            <div className="font-display text-xs sm:text-sm font-bold text-white tracking-wide">
              {greeting}, <span className="text-[#F9C846]">{firstName}</span>
            </div>
          </div>

          {/* MAIN WHEEL BODY: Left Grip Controls | Central MFD LCD | Right Grip Controls */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 sm:gap-5 items-stretch">
            {/* LEFT CARBON GRIP & PUSH-BUTTON CLUSTER */}
            <div className="lg:col-span-3 flex flex-col justify-between gap-3">
              {leftControls.map((ctrl) => renderControlButton(ctrl, 'left'))}
            </div>

            {/* CENTRAL RECESSED TELEMETRY MFD LCD SCREEN */}
            <div className="lg:col-span-6 flex flex-col justify-between">
              <div className="pitwall-mfd-glass rounded-2xl border-2 border-[#23375A] p-4 sm:p-5 flex-1 flex flex-col justify-between gap-4">
                {/* MFD Top Bar */}
                <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-[#1E3254]/80 font-mono-tabular text-[10px] tracking-wider">
                  <span className="text-[#94A3B8]">
                    MODE: <strong className="text-[#22D3EE]">QUALIFYING</strong>
                  </span>
                  <span className="px-2 py-0.5 rounded bg-[#102A56] text-[#F9C846] font-bold">
                    PIT WALL MFD
                  </span>
                  <span className="text-[#94A3B8]">
                    {latestAttempt ? latestAttempt.subject.slice(0, 12).toUpperCase() : 'NO LAP YET'}
                  </span>
                </div>

                {/* MFD 3-Column Digital Cockpit Readout (Mirrors Image 4's Central Gear + Telemetry Grid) */}
                <div className="grid grid-cols-3 gap-2.5 sm:gap-3 items-stretch">
                  {/* Left LCD Cell: Verified Average Score */}
                  <div className="rounded-xl bg-[#070E1C]/90 border border-[#1E3254] p-3 flex flex-col justify-between text-center">
                    <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">
                      Avg Score
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-bold text-[#22D3EE] tabular-nums my-1">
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
                    <div className="text-[10px] text-[#64748B] leading-tight">
                      {scoredCount > 0 ? `${scoredCount} scored` : 'Need 1+ scored'}
                    </div>
                  </div>

                  {/* Center LCD Gear-Indicator Box: Saved Exam Debriefs */}
                  <div className="rounded-xl bg-[#0C1932] border-2 border-[#2D68BA]/70 p-3 flex flex-col justify-between text-center shadow-[inset_0_0_20px_rgba(45,104,186,0.22)]">
                    <div className="font-mono-tabular text-[10px] text-[#CBD5E1] uppercase">
                      Debriefs
                    </div>
                    <div className="font-display text-3xl sm:text-4xl font-extrabold text-white tabular-nums leading-none my-1">
                      <AnimatedTelemetryValue value={totalAnalyses} />
                    </div>
                    <div className="text-[10px] text-[#22D3EE] font-mono-tabular leading-tight">
                      {totalAnalyses === 0 ? 'ARCHIVE EMPTY' : 'PRIVATE SYNC'}
                    </div>
                  </div>

                  {/* Right LCD Cell: Meaningful Study Days */}
                  <div className="rounded-xl bg-[#070E1C]/90 border border-[#1E3254] p-3 flex flex-col justify-between text-center">
                    <div className="font-mono-tabular text-[10px] text-[#94A3B8] uppercase">
                      Study Days
                    </div>
                    <div className="font-display text-xl sm:text-2xl font-bold text-[#F9C846] tabular-nums my-1">
                      <AnimatedTelemetryValue value={activeDays} />
                    </div>
                    <div className="text-[10px] text-[#64748B] leading-tight">
                      Analyses &amp; drills
                    </div>
                  </div>
                </div>

                {/* MFD Live Status Ticker (Updates dynamically on steering button hover) */}
                <div className="rounded-lg bg-[#050A14] border border-[#1E3254] px-3 py-2 flex items-center gap-2 font-mono-tabular text-[11px] text-[#CBD5E1] min-h-[36px]">
                  <span className="text-[#F9C846] font-bold shrink-0">&gt;</span>
                  <span className="truncate">{hoveredInfo || defaultTicker}</span>
                </div>
              </div>
            </div>

            {/* RIGHT CARBON GRIP & PUSH-BUTTON CLUSTER */}
            <div className="lg:col-span-3 flex flex-col justify-between gap-3">
              {rightControls.map((ctrl) => renderControlButton(ctrl, 'right'))}
            </div>
          </div>

          {/* LOWER CHIN: 3 Machined Metallic Rotary Dials (Matching Image 4's Bottom Rotary Cluster) */}
          <div className="mt-5 pt-4 border-t border-[#1E3254]/80 grid grid-cols-3 gap-3 max-w-2xl mx-auto">
            <motion.button
              type="button"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
              onClick={() => fire(() => onNavigate('exam_setup'))}
              onMouseEnter={() => setHoveredInfo('QUICK UPLOAD ▸ Jump straight into PDF / Photo / Manual entry')}
              onMouseLeave={() => setHoveredInfo(null)}
              className="flex items-center justify-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#070E1C] hover:bg-[#10213D] border border-[#23375A] transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#1E3254] to-[#0A1326] border-2 border-[#3B82F6] flex items-center justify-center shrink-0">
                <Zap className="w-3.5 h-3.5 text-[#F9C846]" />
              </span>
              <div className="text-left min-w-0">
                <div className="font-mono-tabular text-[9px] text-[#64748B]">DIAL 01</div>
                <div className="font-display text-[11px] font-bold text-white truncate">NEW LAP</div>
              </div>
            </motion.button>

            <motion.button
              type="button"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
              onClick={() =>
                fire(() => {
                  if (latestAttempt) {
                    onOpenAttempt(latestAttempt.attemptId, 'overview');
                  } else {
                    onNavigate('exam_setup');
                  }
                })
              }
              onMouseEnter={() =>
                setHoveredInfo(
                  latestAttempt
                    ? `LATEST DEBRIEF ▸ ${latestAttempt.examName} (${latestAttempt.subject})`
                    : 'LATEST DEBRIEF ▸ Complete your first lap to unlock'
                )
              }
              onMouseLeave={() => setHoveredInfo(null)}
              className="flex items-center justify-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#070E1C] hover:bg-[#10213D] border border-[#23375A] transition-colors"
            >
              <span className="w-7 h-7 rounded-full bg-gradient-to-br from-[#1E3254] to-[#0A1326] border-2 border-[#22D3EE] flex items-center justify-center shrink-0">
                <span className="w-1.5 h-3 rounded-full bg-[#22D3EE] rotate-45" />
              </span>
              <div className="text-left min-w-0">
                <div className="font-mono-tabular text-[9px] text-[#64748B]">DIAL 02</div>
                <div className="font-display text-[11px] font-bold text-white truncate">
                  {latestAttempt ? 'LAST LAP' : 'START'}
                </div>
              </div>
            </motion.button>

            <motion.button
              type="button"
              data-sfx="none"
              whileTap={shouldReduceMotion ? undefined : { scale: 0.95 }}
              onClick={() => setSoundEnabled(!soundEnabled, { playPreview: true })}
              onMouseEnter={() =>
                setHoveredInfo(
                  soundEnabled
                    ? 'PIT AUDIO ▸ Active (click to mute sound FX)'
                    : 'PIT AUDIO ▸ Muted (click to activate cockpit & wheel-gun SFX)'
                )
              }
              onMouseLeave={() => setHoveredInfo(null)}
              className="flex items-center justify-center gap-2.5 px-3 py-2.5 rounded-xl bg-[#070E1C] hover:bg-[#10213D] border border-[#23375A] transition-colors"
            >
              <span
                className={`w-7 h-7 rounded-full bg-gradient-to-br from-[#1E3254] to-[#0A1326] border-2 flex items-center justify-center shrink-0 ${
                  soundEnabled ? 'border-[#00A9A5]' : 'border-[#475569]'
                }`}
              >
                {soundEnabled ? (
                  <Volume2 className="w-3.5 h-3.5 text-[#00A9A5]" />
                ) : (
                  <VolumeX className="w-3.5 h-3.5 text-[#94A3B8]" />
                )}
              </span>
              <div className="text-left min-w-0">
                <div className="font-mono-tabular text-[9px] text-[#64748B]">DIAL 03</div>
                <div className="font-display text-[11px] font-bold text-white truncate">
                  {soundEnabled ? 'SFX ON' : 'SFX OFF'}
                </div>
              </div>
            </motion.button>
          </div>
        </div>
      </div>
    </section>
  );
}
