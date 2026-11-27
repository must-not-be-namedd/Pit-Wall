import React from 'react';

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
        <path
          d="M2 18L10.5 6H27L23.5 10.5H13L7.5 18H2Z"
          fill="#2D68BA"
        />
        <path
          d="M11 18L15.5 12H25.5L22.5 16H17.5L16 18H11Z"
          fill="#E6EBF5"
        />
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
 * Authentic 5-light FIA start-light progress indicator.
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
  const clamped = Math.max(0, Math.min(total, litCount));
  return (
    <div className="inline-flex items-center gap-3" aria-label={label || `Stage ${clamped} of ${total}`}>
      <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-[#060B16] border border-[#1E3254]">
        {Array.from({ length: total }).map((_, idx) => {
          const active = idx < clamped;
          return (
            <span
              key={idx}
              className={`w-2.5 h-2.5 rounded-full transition-colors ${
                active
                  ? clamped === total
                    ? 'bg-[#00A9A5]'
                    : 'bg-[#F9C846]'
                  : 'bg-[#1E3254]'
              }`}
            />
          );
        })}
      </div>
      {label && (
        <span className="text-xs font-mono-tabular text-[#94A3B8]">{label}</span>
      )}
    </div>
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
        <circle
          stroke={percentage !== null ? '#3B82F6' : '#475569'}
          fill="transparent"
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${circumference} ${circumference}`}
          style={{ strokeDashoffset, transition: 'stroke-dashoffset 400ms ease-out' }}
          r={normalizedRadius}
          cx={radius}
          cy={radius}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {marksObtained !== null ? (
          <>
            <div className="font-display text-2xl font-bold text-[#E6EBF5] tabular-nums leading-none">
              {marksObtained}
              <span className="text-sm font-normal text-[#94A3B8]">/{maximumMarks}</span>
            </div>
            <div className="mt-1.5 font-mono-tabular text-sm font-semibold text-[#22D3EE]">
              {percentage !== null ? `${percentage}%` : '—'}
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
 * Restrained F1 circuit sector telemetry contour vector (inspired by Monaco race-control map).
 */
export function CircuitTrackTelemetrySvg({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 420 260"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      {/* Subtle topographic grid lines */}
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

      {/* Track outer racing line */}
      <path
        d="M54 202 C 36 188, 38 148, 66 132 L 122 104 C 148 90, 146 58, 178 44 C 216 28, 286 38, 326 62 C 362 84, 376 122, 356 154 C 338 184, 294 176, 268 192 C 242 208, 224 226, 172 224 L 88 218 C 72 216, 62 208, 54 202 Z"
        stroke="#2D68BA"
        strokeWidth="4"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeOpacity="0.4"
      />
      {/* Sector 1 — Precision Blue */}
      <path
        d="M54 202 C 36 188, 38 148, 66 132 L 122 104 C 148 90, 146 58, 178 44"
        stroke="#3B82F6"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Sector 2 — Telemetry Cyan */}
      <path
        d="M178 44 C 216 28, 286 38, 326 62 C 362 84, 376 122, 356 154"
        stroke="#00A9A5"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      {/* Sector 3 — Racing Yellow */}
      <path
        d="M356 154 C 338 184, 294 176, 268 192 C 242 208, 224 226, 172 224 L 88 218 C 72 216, 62 208, 54 202"
        stroke="#F9C846"
        strokeWidth="2.5"
        strokeLinecap="round"
      />

      {/* Sector nodes */}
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
