import React, { useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Volume2, VolumeX } from 'lucide-react';
import { useSound } from '../context/SoundContext';

export function PitWallLogo({ compact = false }: { compact?: boolean }) {
  return (
    <div className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        width="32"
        height="24"
        viewBox="0 0 36 24"
        fill="none"
        aria-hidden="true"
        className="shrink-0"
      >
        <path d="M2 18L10.5 6H27L23.5 10.5H13L7.5 18H2Z" fill="#2D68BA" />
        <path d="M11 18L15.5 12H25.5L22.5 16H17.5L16 18H11Z" fill="#E6EBF5" />
        <path d="M28.5 6H32L24.5 18H21L28.5 6Z" fill="#F9C846" />
        <path d="M33.5 6H35.5L28 18H26L33.5 6Z" fill="#00A9A5" />
      </svg>
      {!compact && (
        <span className="font-display text-lg font-bold tracking-wider text-[#E6EBF5]">
          PIT WALL
        </span>
      )}
    </div>
  );
}

/**
 * Authentic 5-light FIA start-light progress indicator with sequential reduced-motion-safe activation.
 * Driven strictly by real stage counts — never fake pulsing lights.
 */
export function StartLightsIndicator({
  litCount,
  total = 5,
  label,
}: {
  litCount: number;
  total?: number;
  label?: string;
}) {
  const shouldReduceMotion = useReducedMotion();
  const clamped = Math.max(0, Math.min(total, litCount));

  return (
    <div className="inline-flex items-center gap-3" aria-label={label || `Stage ${clamped} of ${total}`}>
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060B16] border border-[#1E3254]">
        {Array.from({ length: total }).map((_, idx) => {
          const active = idx < clamped;
          const colorHex = active
            ? clamped === total
              ? '#00A9A5'
              : '#F9C846'
            : '#1E3254';

          if (shouldReduceMotion) {
            return (
              <span
                key={idx}
                className="w-2.5 h-2.5 rounded-full"
                style={{ backgroundColor: colorHex }}
              />
            );
          }

          return (
            <motion.span
              key={idx}
              initial={{ scale: 0.85, opacity: 0.6 }}
              animate={{
                scale: active ? 1 : 0.9,
                opacity: 1,
                backgroundColor: colorHex,
              }}
              transition={{ duration: 0.24, delay: idx * 0.05, ease: 'easeOut' }}
              className="w-2.5 h-2.5 rounded-full"
            />
          );
        })}
      </div>
      {label && <span className="text-xs font-mono-tabular text-[#94A3B8]">{label}</span>}
    </div>
  );
}

/**
 * Smooth telemetry counter readout (respects prefers-reduced-motion).
 */
export function AnimatedTelemetryValue({
  value,
  suffix = '',
  decimals = 0,
}: {
  value: number;
  suffix?: string;
  decimals?: number;
}) {
  const shouldReduceMotion = useReducedMotion();
  const [display, setDisplay] = useState<number>(shouldReduceMotion ? value : 0);

  useEffect(() => {
    if (shouldReduceMotion) {
      setDisplay(value);
      return;
    }
    let raf = 0;
    const startVal = display;
    const delta = value - startVal;
    const duration = 520;
    const t0 = performance.now();

    const step = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      const eased = 1 - Math.pow(1 - p, 3);
      setDisplay(startVal + delta * eased);
      if (p < 1) {
        raf = requestAnimationFrame(step);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [value, shouldReduceMotion]);

  const formatted =
    decimals > 0
      ? (Math.round(display * Math.pow(10, decimals)) / Math.pow(10, decimals)).toFixed(decimals)
      : String(Math.round(display));

  return (
    <>
      {formatted}
      {suffix}
    </>
  );
}

/**
 * Clean precision telemetry score ring for Debrief Performance Overview.
 */
export function ScoreRingSvg({
  marksObtained,
  maximumMarks,
  percentage,
}: {
  marksObtained: number | null;
  maximumMarks: number;
  percentage: number | null;
}) {
  const shouldReduceMotion = useReducedMotion();
  const radius = 64;
  const stroke = 10;
  const normalizedRadius = radius - stroke / 2;
  const circumference = normalizedRadius * 2 * Math.PI;
  const pctClamped = percentage !== null ? Math.max(0, Math.min(100, percentage)) : 0;
  const strokeDashoffset = circumference - (pctClamped / 100) * circumference;

  return (
    <div className="relative inline-flex items-center justify-center w-40 h-40 shrink-0">
      <svg height={radius * 2} width={radius * 2} className="-rotate-90" aria-hidden="true">
        <circle
          stroke="#162744"
          fill="transparent"
          strokeWidth={stroke}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
        <motion.circle
          stroke={percentage !== null ? '#3B82F6' : '#475569'}
          fill="transparent"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          initial={{ strokeDashoffset: shouldReduceMotion ? strokeDashoffset : circumference }}
          animate={{ strokeDashoffset }}
          transition={{ duration: shouldReduceMotion ? 0 : 0.75, ease: 'easeOut' }}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {marksObtained !== null ? (
          <>
            <div className="font-display text-2xl font-bold text-[#E6EBF5] tabular-nums leading-none">
              <AnimatedTelemetryValue
                value={marksObtained}
                decimals={Number.isInteger(marksObtained) ? 0 : 1}
              />
              <span className="text-sm font-normal text-[#94A3B8]">/{maximumMarks}</span>
            </div>
            <div className="mt-1.5 font-mono-tabular text-sm font-semibold text-[#22D3EE]">
              {percentage !== null ? (
                <AnimatedTelemetryValue
                  value={percentage}
                  decimals={Number.isInteger(percentage) ? 0 : 1}
                  suffix="%"
                />
              ) : (
                '—'
              )}
            </div>
          </>
        ) : (
          <>
            <div className="font-display text-base font-bold text-[#F9C846] leading-tight">
              Unknown
            </div>
            <div className="mt-1 font-mono-tabular text-xs text-[#94A3B8]">
              Max {maximumMarks}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Compact header Mute / Volume control for opt-in Pit Wall sound cues (silent by default).
 */
export function SoundControlPopover() {
  const { soundEnabled, audioUnlocked, volume, setSoundEnabled, setVolume, triggerEngineRev } = useSound();
  const [open, setOpen] = useState(false);

  return (
    <div className="relative flex items-center gap-2">
      <button
        type="button"
        onClick={triggerEngineRev}
        title="Play F1 engine startup rev (DRH-BRH!)"
        className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#F9C846]/45 text-[11px] font-display font-bold tracking-wider text-[#F9C846] transition-colors"
      >
        DRH-BRH!
      </button>

      <div className="inline-flex items-center rounded-lg bg-[#0E1A30] border border-[#1E3254]">
        <button
          type="button"
          data-sfx="none"
          onClick={() => setSoundEnabled(!soundEnabled)}
          aria-pressed={soundEnabled}
          aria-label={soundEnabled ? 'Mute Pit Wall engine & sound effects' : 'Enable Pit Wall engine & sound effects'}
          title={soundEnabled ? 'Race engine audio ON (click to mute)' : 'Audio muted (click to enable)'}
          className="relative inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors"
        >
          {soundEnabled ? (
            <Volume2 className="w-4 h-4 text-[#22D3EE]" />
          ) : (
            <VolumeX className="w-4 h-4 text-[#64748B]" />
          )}
          {soundEnabled && !audioUnlocked && (
            <span
              className="w-1.5 h-1.5 rounded-full bg-[#F9C846] animate-pulse"
              title="Tap anywhere to start F1 engine audio"
            />
          )}
          <span className="hidden sm:inline font-mono-tabular text-[11px]">
            {soundEnabled ? `${Math.round(volume * 100)}%` : 'Muted'}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setOpen((o) => !o)}
          aria-expanded={open}
          aria-label="Adjust sound volume"
          className="px-1.5 py-1.5 border-l border-[#1E3254] text-[10px] text-[#94A3B8] hover:text-white"
        >
          ▾
        </button>
      </div>

      {open && (
        <div className="absolute right-0 top-full mt-2 w-60 rounded-xl bg-[#0A1326] border border-[#1E3254] p-3.5 shadow-xl z-50 space-y-3">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-white">Race Engine Audio</span>
            <button
              type="button"
              data-sfx="none"
              onClick={() => setSoundEnabled(!soundEnabled)}
              className={`px-2 py-0.5 rounded text-[11px] font-semibold ${
                soundEnabled
                  ? 'bg-[#00A9A5]/20 text-[#22D3EE] border border-[#00A9A5]/40'
                  : 'bg-[#12213C] text-[#94A3B8] border border-[#1E3254]'
              }`}
            >
              {soundEnabled ? 'Active' : 'Muted'}
            </button>
          </div>
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-[#94A3B8]">
              <label htmlFor="pitwall-vol-slider">Volume</label>
              <span className="font-mono-tabular">{Math.round(volume * 100)}%</span>
            </div>
            <input
              id="pitwall-vol-slider"
              type="range"
              min={0}
              max={100}
              value={Math.round(volume * 100)}
              onChange={(e) => {
                const next = Number(e.target.value) / 100;
                setVolume(next);
                if (next > 0 && !soundEnabled) {
                  setSoundEnabled(true, { playPreview: false });
                }
              }}
              className="w-full accent-[#3B82F6]"
            />
          </div>
          <button
            type="button"
            onClick={triggerEngineRev}
            className="w-full px-3 py-1.5 rounded-lg bg-[#102A56] hover:bg-[#2D68BA] border border-[#2D68BA]/60 text-[11px] font-display font-bold tracking-wider text-[#F9C846] transition-colors"
          >
            REV ENGINE · DRH-BRH!
          </button>
          <p className="text-[11px] text-[#64748B] leading-snug">
            Mild pit-lane F1 engine hum plays in the background. Mute anytime above.
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Restrained F1 circuit sector telemetry contour vector (inspired by Monaco race-control map).
 */
export function CircuitTrackTelemetrySvg({ className = '' }: { className?: string }) {
  return (
    <svg viewBox="0 0 420 260" fill="none" aria-hidden="true" className={className}>
      <g stroke="#1E3254" strokeOpacity="0.45" strokeWidth="1">
        <line x1="0" y1="52" x2="420" y2="52" />
        <line x1="0" y1="104" x2="420" y2="104" />
        <line x1="0" y1="156" x2="420" y2="156" />
        <line x1="0" y1="208" x2="420" y2="208" />
        <line x1="84" y1="0" x2="84" y2="260" />
        <line x1="168" y1="0" x2="168" y2="260" />
        <line x1="252" y1="0" x2="252" y2="260" />
        <line x1="336" y1="0" x2="336" y2="260" />
      </g>

      <path
        d="M54 202 C 36 188, 38 148, 66 132 L 122 104 C 148 90, 146 58, 178 44 C 216 28, 286 38, 326 62 C 362 84, 376 122, 356 154 C 338 184, 294 176, 268 192 C 242 208, 224 226, 172 224 L 88 218 C 72 216, 62 208, 54 202 Z"
        stroke="#2D68BA"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.4"
      />
      <path
        d="M54 202 C 36 188, 38 148, 66 132 L 122 104 C 148 90, 146 58, 178 44"
        stroke="#3B82F6"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M178 44 C 216 28, 286 38, 326 62 C 362 84, 376 122, 356 154"
        stroke="#00A9A5"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path
        d="M356 154 C 338 184, 294 176, 268 192 C 242 208, 224 226, 172 224 L 88 218 C 72 216, 62 208, 54 202"
        stroke="#F9C846"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      <circle cx="54" cy="202" r="4.5" fill="#E6EBF5" />
      <circle cx="178" cy="44" r="4.5" fill="#3B82F6" />
      <circle cx="356" cy="154" r="4.5" fill="#00A9A5" />

      <text x="68" y="192" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
        S1 · EXTRACTION
      </text>
      <text x="190" y="22" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
        S2 · DIAGNOSIS
      </text>
      <text x="242" y="244" fill="#94A3B8" fontSize="10" fontFamily="JetBrains Mono, monospace">
        S3 · PIT-STOP PLAN
      </text>
    </svg>
  );
}
