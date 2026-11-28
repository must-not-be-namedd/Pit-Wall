import React, { Suspense, useEffect, useState } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardCheck,
  FileSearch,
  ShieldCheck,
  Target,
  TrendingUp,
} from 'lucide-react';
import {
  CircuitTrackTelemetrySvg,
  PitWallLogo,
  SoundControlPopover,
  StartLightsIndicator,
} from '../components/MotorsportMotifs';
import { useSound } from '../context/SoundContext';

const LazyPitWall3DStage = React.lazy(() => import('../components/PitWall3DStage'));

export function WelcomeScreen({
  onStartOnboarding,
  onGoToAuth,
}: {
  onStartOnboarding: () => void;
  onGoToAuth: () => void;
}) {
  const shouldReduceMotion = useReducedMotion();
  const { playCue } = useSound();
  const [litLights, setLitLights] = useState<number>(shouldReduceMotion ? 5 : 1);

  const handleEnterAuth = () => {
    playCue('engine_drh_brh');
    onGoToAuth();
  };

  const handleOpenBriefing = () => {
    playCue('confirm');
    onStartOnboarding();
  };

  // Non-blocking FIA 5-light start sequence on entry
  useEffect(() => {
    if (shouldReduceMotion) {
      setLitLights(5);
      return;
    }
    const timers: Array<ReturnType<typeof setTimeout>> = [];
    for (let step = 2; step <= 5; step += 1) {
      timers.push(
        setTimeout(() => {
          setLitLights(step);
        }, (step - 1) * 190)
      );
    }
    return () => timers.forEach((t) => clearTimeout(t));
  }, [shouldReduceMotion]);

  return (
    <div className="min-h-screen pitwall-grid-bg text-[#E6EBF5] flex flex-col">
      {/* Clean 3-zone Top Bar Contract */}
      <header className="w-full max-w-6xl mx-auto px-6 py-5 flex items-center justify-between gap-4 sm:gap-8">
        <PitWallLogo />
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-[#94A3B8]">
          <a href="#workflow" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
            How It Works
          </a>
          <a href="#standards" className="hover:text-white transition-colors whitespace-nowrap shrink-0">
            Trust Model
          </a>
          <button
            type="button"
            onClick={handleOpenBriefing}
            className="hover:text-white transition-colors whitespace-nowrap shrink-0"
          >
            Briefing
          </button>
        </nav>
        <div className="flex items-center gap-2.5 shrink-0">
          <SoundControlPopover />
          <button
            type="button"
            onClick={handleEnterAuth}
            className="px-4 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Sign In
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 py-10 lg:py-14 space-y-16">
        {/* Hero Split with Interactive 3D Pit Wall Stage */}
        <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="lg:col-span-6 space-y-6"
          >
            <StartLightsIndicator
              litCount={litLights}
              label={litLights === 5 ? 'LIGHTS OUT · RACE CONTROL READY' : 'INITIALISING START SEQUENCE…'}
            />
            <h1 className="font-display text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.12] [text-wrap:balance]">
              Your Personal Race Engineer for Exam Preparation
            </h1>
            <p className="text-base sm:text-lg text-[#94A3B8] max-w-xl leading-relaxed">
              Upload your marked answer sheet or log section marks. Pit Wall diagnoses exactly where marks were lost, verifies every calculation deterministically, and pairs you with{' '}
              <span className="text-[#E6EBF5] font-medium">Engineer’s Radio</span> to build a focused Pit-Stop Strategy before your next paper.
            </p>
            <div className="flex flex-wrap items-center gap-4 pt-2">
              <button
                type="button"
                onClick={handleEnterAuth}
                className="inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white font-semibold text-sm transition-colors whitespace-nowrap"
              >
                Enter Race Control
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleOpenBriefing}
                className="inline-flex items-center gap-2 px-5 py-3 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] text-[#E6EBF5] font-medium text-sm transition-colors whitespace-nowrap"
              >
                3-Step Briefing
              </button>
            </div>
            <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-x-4 gap-y-1.5 pt-2 text-xs text-[#94A3B8]">
              <span>Multi-page PDF & photo analysis</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Deterministic server mark math</span>
              <span aria-hidden="true" className="hidden sm:inline">·</span>
              <span>Live Engineer’s Radio AI tutor</span>
            </div>
          </motion.div>

          <motion.div
            initial={shouldReduceMotion ? false : { opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            transition={{ duration: 0.4, ease: 'easeOut', delay: 0.08 }}
            className="lg:col-span-6 space-y-3"
          >
            <Suspense
              fallback={
                <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
                  <CircuitTrackTelemetrySvg className="w-full h-auto" />
                </div>
              }
            >
              <LazyPitWall3DStage
                mode="welcome"
                statusBadge="PIT WALL 3D TELEMETRY BAY"
                subtitle="Drag to inspect F1 telemetry chassis · Toggle 2D anytime"
                heightClass="h-72 sm:h-80"
              />
            </Suspense>

            <div className="grid grid-cols-3 gap-3 bg-[#0E1A30] border border-[#1E3254] rounded-xl p-4 text-xs">
              <div>
                <div className="font-mono-tabular text-[#3B82F6] font-semibold">Sector 1</div>
                <div className="text-[#94A3B8] mt-0.5">Long-PDF & photo intake</div>
              </div>
              <div>
                <div className="font-mono-tabular text-[#00A9A5] font-semibold">Sector 2</div>
                <div className="text-[#94A3B8] mt-0.5">Mistake & mark proof</div>
              </div>
              <div>
                <div className="font-mono-tabular text-[#F9C846] font-semibold">Sector 3</div>
                <div className="text-[#94A3B8] mt-0.5">Pit-Stop & Radio Q&A</div>
              </div>
            </div>
          </motion.div>
        </section>

        {/* Core 3-Pillar Workflow */}
        <section id="workflow" className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-3">
            <FileSearch className="w-6 h-6 text-[#3B82F6]" />
            <h2 className="font-display text-base font-semibold text-white">Analyse Full Exam Papers</h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Submit multi-page PDFs (25, 45+ pages with zero truncation) or page photos, plus optional question paper and official marking scheme.
            </p>
          </div>
          <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-3">
            <TrendingUp className="w-6 h-6 text-[#00A9A5]" />
            <h2 className="font-display text-base font-semibold text-white">Track Real Progress</h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Compare attempts across subjects with honest comparability checks and recurring mistake patterns derived strictly from your saved history.
            </p>
          </div>
          <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-3">
            <Target className="w-6 h-6 text-[#F9C846]" />
            <h2 className="font-display text-base font-semibold text-white">Consult Engineer’s Radio</h2>
            <p className="text-sm text-[#94A3B8] leading-relaxed">
              Turn every lost mark into prioritised Pit-Stop drills and ask your live AI Race Engineer for step-by-step solutions and practice questions.
            </p>
          </div>
        </section>

        {/* Trust & Academic Rigor */}
        <section
          id="standards"
          className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6"
        >
          <div className="space-y-2 max-w-2xl">
            <div className="inline-flex items-center gap-2 text-xs font-mono-tabular text-[#22D3EE]">
              <ShieldCheck className="w-4 h-4" />
              <span>EVIDENCE-FIRST ACADEMIC GUARDRAILS</span>
            </div>
            <h2 className="font-display text-lg font-semibold text-white">
              Never guesses unknown marks. Never stores raw answer-sheet images in your database.
            </h2>
            <p className="text-sm text-[#94A3B8]">
              Original uploads are processed transiently on the authenticated server and discarded immediately after structured validation. Unknown or illegible marks stay clearly flagged for your confirmation instead of becoming zero.
            </p>
          </div>
          <button
            type="button"
            onClick={handleEnterAuth}
            className="px-5 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            Create Student Account
          </button>
        </section>
      </main>

      <footer className="border-t border-[#1E3254] py-5 px-6 text-center text-xs text-[#64748B]">
        Pit Wall · Evidence-based examination evaluation for Class 10 & Class 12 students
      </footer>
    </div>
  );
}

const ONBOARDING_STEPS = [
  {
    index: 1,
    title: 'Analyse Your Papers',
    subtitle: 'Resumable large-PDF & photo intake — or quick Manual Marks Entry',
    description:
      'Upload your marked answer sheet (plus optional question paper and official marking scheme). Pit Wall streams large scans in 2 MB chunks, batches long PDFs in exact page order so no page is dropped, and reconciles every score deterministically.',
    icon: FileSearch,
    bullets: [
      'Distinguishes visible examiner marks, student-entered marks, AI estimates, and unknown values',
      'Processes 25, 45+ page PDFs in ordered batches with original page references preserved',
      'Transient processing: raw uploads are discarded immediately after validation',
    ],
  },
  {
    index: 2,
    title: 'Diagnose Real Causes',
    subtitle: 'Evidence-backed mistakes, red-pen annotations & confirmation flags',
    description:
      'Every mistake cites concrete proof from your sheet—whether a calculation slip, formula error, missing key point, or presentation gap—so you never waste study time guessing why marks were deducted.',
    icon: ClipboardCheck,
    bullets: [
      'Separates observed facts from inferences and flags unclear handwriting for confirmation',
      'Categorises mistakes across a structured 12-point academic taxonomy',
      'Provides step-by-step suggested corrections tied to the exact question and page',
    ],
  },
  {
    index: 3,
    title: 'Pit-Stop Strategy & Engineer’s Radio',
    subtitle: 'Prioritised practice plan, live AI Race Engineer & multi-attempt telemetry',
    description:
      'Receive 3 to 5 focused actions ranked by impact, ask Engineer’s Radio step-by-step follow-up questions grounded in your saved reports, and track genuine score improvements over time.',
    icon: Target,
    bullets: [
      'Live Engineer’s Radio chatbot explains lost marks, math steps, and targeted practice problems',
      'Recurring mistake patterns appear only when evidenced across multiple attempts',
      'Like-for-like exam comparability disclosed transparently on every chart',
    ],
  },
];

export function OnboardingScreen({
  onComplete,
  onSkip,
}: {
  onComplete: () => void;
  onSkip: () => void;
}) {
  const { playCue } = useSound();
  const [stepIdx, setStepIdx] = useState(0);
  const current = ONBOARDING_STEPS[stepIdx];
  const Icon = current.icon;

  const handleComplete = () => {
    playCue('engine_drh_brh');
    onComplete();
  };

  const handleSkip = () => {
    playCue('engine_drh_brh');
    onSkip();
  };

  return (
    <div className="min-h-screen pitwall-grid-bg text-[#E6EBF5] flex flex-col">
      <header className="w-full max-w-4xl mx-auto px-6 py-5 flex items-center justify-between">
        <PitWallLogo />
        <button
          type="button"
          onClick={handleSkip}
          className="text-sm text-[#94A3B8] hover:text-white transition-colors"
        >
          Skip to Sign In
        </button>
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-8">
        <div className="max-w-2xl w-full bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-10 space-y-6">
          <div className="flex items-center justify-between">
            <StartLightsIndicator
              litCount={stepIdx + 1}
              total={3}
              label={`BRIEFING 0${current.index} / 03`}
            />
            <span className="text-xs font-mono-tabular text-[#22D3EE]">
              STEP {current.index} OF 3
            </span>
          </div>

          <div className="flex items-start gap-4">
            <div className="w-12 h-12 rounded-xl bg-[#102A56] border border-[#2D68BA]/60 flex items-center justify-center shrink-0">
              <Icon className="w-6 h-6 text-[#F9C846]" />
            </div>
            <div>
              <h1 className="font-display text-2xl font-bold text-white">{current.title}</h1>
              <p className="text-sm text-[#22D3EE] mt-1">{current.subtitle}</p>
            </div>
          </div>

          <p className="text-sm sm:text-base text-[#CBD5E1] leading-relaxed">
            {current.description}
          </p>

          <ul className="space-y-2.5 pt-2">
            {current.bullets.map((b, idx) => (
              <li key={idx} className="flex items-start gap-2.5 text-sm text-[#94A3B8]">
                <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0 mt-0.5" />
                <span>{b}</span>
              </li>
            ))}
          </ul>

          <div className="flex items-center justify-between pt-4 border-t border-[#1E3254]">
            <button
              type="button"
              onClick={() => setStepIdx((s) => Math.max(0, s - 1))}
              disabled={stepIdx === 0}
              className="px-4 py-2 rounded-lg text-sm font-medium text-[#94A3B8] hover:text-white disabled:opacity-40 transition-colors"
            >
              Previous
            </button>

            <div className="flex items-center gap-2" role="tablist" aria-label="Onboarding steps">
              {ONBOARDING_STEPS.map((s, idx) => (
                <button
                  key={s.index}
                  type="button"
                  role="tab"
                  aria-selected={idx === stepIdx}
                  aria-label={`Step ${s.index}: ${s.title}`}
                  onClick={() => setStepIdx(idx)}
                  className={`h-2 rounded-full transition-all ${
                    idx === stepIdx ? 'w-8 bg-[#3B82F6]' : 'w-2 bg-[#1E3254]'
                  }`}
                />
              ))}
            </div>

            {stepIdx < ONBOARDING_STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStepIdx((s) => s + 1)}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors"
              >
                Next
                <ArrowRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                onClick={handleComplete}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors"
              >
                Continue to Sign In
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
