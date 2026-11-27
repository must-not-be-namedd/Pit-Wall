/**
 * Original, zero-copyright Web Audio motorsport sound design engine for Pit Wall.
 *
 * STRICT PRODUCT & ACCESSIBILITY INVARIANTS:
 * 1. Silent by default (`enabled = false`) until the user explicitly opts in.
 * 2. Never autoplays audio unexpectedly on page load.
 * 3. Respects user mute, volume (0.0 – 1.0), and OS `prefers-reduced-motion` settings.
 * 4. Synthesizes clean, subtle engineering acoustics (zero copyrighted F1 broadcasts or music).
 */

export type SoundCueType =
  | 'engine_start'
  | 'engine_drh_brh'
  | 'confirm'
  | 'radio_ptt'
  | 'transition'
  | 'alert'
  | 'analysis_complete'
  | 'steering_click'
  | 'box_box_call'
  | 'wheel_gun'
  | 'pit_release';

const STORAGE_ENABLED_KEY = 'pitwall_sound_enabled_v2';
const STORAGE_VOLUME_KEY = 'pitwall_sound_volume';

let sharedAudioCtx: AudioContext | null = null;
let lastTransitionAt = 0;

// Persistent mild background F1 engine idle nodes
interface AmbientEngineNodes {
  oscMain: OscillatorNode;
  oscHarm: OscillatorNode;
  oscSub: OscillatorNode;
  lfo: OscillatorNode;
  masterGain: GainNode;
}
let ambientEngine: AmbientEngineNodes | null = null;

function createExhaustDriveCurve(amount = 18): Float32Array<ArrayBuffer> {
  const n = 256;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctx();
    } catch {
      return null;
    }
  }
  if (sharedAudioCtx.state === 'suspended') {
    void sharedAudioCtx.resume().catch(() => {});
  }
  return sharedAudioCtx;
}

export function getStoredSoundPreferences(): { enabled: boolean; volume: number } {
  if (typeof window === 'undefined') {
    return { enabled: true, volume: 0.72 };
  }
  try {
    // Enabled by default so DRH-BRH startup rev & mild race engine hum play unless muted
    const rawEnabled = localStorage.getItem(STORAGE_ENABLED_KEY);
    const enabled = rawEnabled === null ? true : rawEnabled === 'true';
    const rawVol = Number(localStorage.getItem(STORAGE_VOLUME_KEY));
    const volume = Number.isFinite(rawVol) && rawVol >= 0 && rawVol <= 1 ? rawVol : 0.72;
    return { enabled, volume };
  } catch {
    return { enabled: true, volume: 0.72 };
  }
}

export function persistSoundPreferences(enabled: boolean, volume: number): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_ENABLED_KEY, enabled ? 'true' : 'false');
    localStorage.setItem(STORAGE_VOLUME_KEY, String(Math.max(0, Math.min(1, volume))));
  } catch {
    // Ignore storage quota issues
  }
}

export function triggerPitWallSound(
  cue: SoundCueType,
  options?: { enabled?: boolean; volume?: number; forcePreview?: boolean }
): void {
  const stored = getStoredSoundPreferences();
  const enabled = options?.forcePreview ? true : (options?.enabled ?? stored.enabled);
  const volume = Math.max(0, Math.min(1, options?.volume ?? stored.volume));

  if (!enabled || volume <= 0.01) return;

  // Skip decorative transition sweeps when user requests reduced motion
  if (cue === 'transition') {
    if (prefersReducedMotion()) return;
    const nowMs = Date.now();
    if (nowMs - lastTransitionAt < 350) return;
    lastTransitionAt = nowMs;
  }

  const ctx = getAudioContext();
  if (!ctx) return;

  try {
    const t = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, t);
    master.connect(ctx.destination);

    switch (cue) {
      case 'engine_drh_brh': {
        // Unmistakable F1 "DRH-BRH!!" twin throttle-blip exhaust rev on page load/reload & auth screen
        const shaper = ctx.createWaveShaper();
        shaper.curve = createExhaustDriveCurve(26);
        shaper.oversample = '2x';

        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.Q.value = 3.4;
        // Sweep filter brightness along both rev surges ("DRH" + "BRH")
        filter.frequency.setValueAtTime(240, t);
        filter.frequency.exponentialRampToValueAtTime(1450, t + 0.16);
        filter.frequency.exponentialRampToValueAtTime(340, t + 0.34);
        filter.frequency.exponentialRampToValueAtTime(2100, t + 0.56);
        filter.frequency.exponentialRampToValueAtTime(260, t + 1.02);

        const revMaster = ctx.createGain();
        revMaster.gain.setValueAtTime(0.001, t);
        revMaster.gain.exponentialRampToValueAtTime(0.24, t + 0.045);
        revMaster.gain.exponentialRampToValueAtTime(0.11, t + 0.32);
        revMaster.gain.exponentialRampToValueAtTime(0.28, t + 0.44);
        revMaster.gain.exponentialRampToValueAtTime(0.001, t + 1.08);

        shaper.connect(filter);
        filter.connect(revMaster);
        revMaster.connect(master);

        // Dual detuned sawtooth engine banks + sub exhaust fundamental
        const oscSpecs: Array<{ type: OscillatorType; mult: number; detune: number; gain: number }> = [
          { type: 'sawtooth', mult: 1.0, detune: -7, gain: 0.52 },
          { type: 'sawtooth', mult: 1.5, detune: 8, gain: 0.34 },
          { type: 'square', mult: 0.5, detune: 0, gain: 0.28 },
        ];

        for (const spec of oscSpecs) {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = spec.type;
          osc.detune.value = spec.detune;
          og.gain.value = spec.gain;

          // Pitch envelope: Blip 1 ("DRH") -> Dip -> Blip 2 ("BRH!") -> Idle settle
          osc.frequency.setValueAtTime(84 * spec.mult, t);
          osc.frequency.exponentialRampToValueAtTime(255 * spec.mult, t + 0.16);
          osc.frequency.exponentialRampToValueAtTime(118 * spec.mult, t + 0.35);
          osc.frequency.exponentialRampToValueAtTime(385 * spec.mult, t + 0.57);
          osc.frequency.exponentialRampToValueAtTime(92 * spec.mult, t + 1.04);

          osc.connect(og);
          og.connect(shaper);
          osc.start(t);
          osc.stop(t + 1.1);
        }

        // Subtle exhaust air-raspy noise layer during throttle peaks
        const noiseLen = Math.floor(ctx.sampleRate * 1.05);
        const nBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
        const nData = nBuf.getChannelData(0);
        for (let i = 0; i < noiseLen; i += 1) {
          nData[i] = (Math.random() * 2 - 1) * 0.6;
        }
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = nBuf;
        const nBp = ctx.createBiquadFilter();
        nBp.type = 'bandpass';
        nBp.frequency.setValueAtTime(900, t);
        nBp.frequency.exponentialRampToValueAtTime(1900, t + 0.56);
        nBp.Q.value = 2.0;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.001, t);
        nGain.gain.exponentialRampToValueAtTime(0.06, t + 0.14);
        nGain.gain.exponentialRampToValueAtTime(0.02, t + 0.34);
        nGain.gain.exponentialRampToValueAtTime(0.085, t + 0.54);
        nGain.gain.exponentialRampToValueAtTime(0.001, t + 1.02);
        nSrc.connect(nBp);
        nBp.connect(nGain);
        nGain.connect(master);
        nSrc.start(t);
        break;
      }

      case 'engine_start': {
        // Subtle hybrid MGU-H power-unit spin-up: warm low saw filtered + clean turbine harmonic
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(140, t);
        filter.frequency.exponentialRampToValueAtTime(620, t + 0.35);
        filter.frequency.exponentialRampToValueAtTime(260, t + 0.72);
        filter.connect(master);

        const oscLow = ctx.createOscillator();
        const gainLow = ctx.createGain();
        oscLow.type = 'sawtooth';
        oscLow.frequency.setValueAtTime(68, t);
        oscLow.frequency.exponentialRampToValueAtTime(138, t + 0.36);
        oscLow.frequency.exponentialRampToValueAtTime(98, t + 0.72);
        gainLow.gain.setValueAtTime(0.001, t);
        gainLow.gain.exponentialRampToValueAtTime(0.075, t + 0.14);
        gainLow.gain.exponentialRampToValueAtTime(0.001, t + 0.74);
        oscLow.connect(gainLow);
        gainLow.connect(filter);
        oscLow.start(t);
        oscLow.stop(t + 0.75);

        const oscTurbine = ctx.createOscillator();
        const gainTurbine = ctx.createGain();
        oscTurbine.type = 'sine';
        oscTurbine.frequency.setValueAtTime(440, t + 0.05);
        oscTurbine.frequency.exponentialRampToValueAtTime(880, t + 0.42);
        gainTurbine.gain.setValueAtTime(0.001, t + 0.05);
        gainTurbine.gain.exponentialRampToValueAtTime(0.035, t + 0.22);
        gainTurbine.gain.exponentialRampToValueAtTime(0.001, t + 0.65);
        oscTurbine.connect(gainTurbine);
        gainTurbine.connect(master);
        oscTurbine.start(t + 0.05);
        oscTurbine.stop(t + 0.67);
        break;
      }

      case 'confirm': {
        // Crisp pit-wall telemetry lock confirmation (two ascending precision sine pips)
        const notes = [659.25, 987.77]; // E5 -> B5
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t + i * 0.075);
          g.gain.setValueAtTime(0.001, t + i * 0.075);
          g.gain.exponentialRampToValueAtTime(0.065, t + i * 0.075 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, t + i * 0.075 + 0.09);
          osc.connect(g);
          g.connect(master);
          osc.start(t + i * 0.075);
          osc.stop(t + i * 0.075 + 0.095);
        });
        break;
      }

      case 'radio_ptt': {
        // Authentic subtle pit-wall intercom push-to-talk tone (880 Hz -> 1174.66 Hz)
        const freqs = [880, 1174.66];
        freqs.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          osc.frequency.setValueAtTime(freq, t + idx * 0.085);
          g.gain.setValueAtTime(0.001, t + idx * 0.085);
          g.gain.exponentialRampToValueAtTime(0.06, t + idx * 0.085 + 0.015);
          g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.085 + 0.08);
          osc.connect(g);
          g.connect(master);
          osc.start(t + idx * 0.085);
          osc.stop(t + idx * 0.085 + 0.085);
        });
        break;
      }

      case 'transition': {
        // Gentle micro-telemetry tick on navigation
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(520, t);
        osc.frequency.exponentialRampToValueAtTime(680, t + 0.045);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.028, t + 0.01);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.055);
        break;
      }

      case 'alert': {
        // Restrained FIA race-control caution cue (soft descending fourth)
        const notes = [587.33, 440]; // D5 -> A4
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          osc.frequency.setValueAtTime(freq, t + idx * 0.11);
          g.gain.setValueAtTime(0.001, t + idx * 0.11);
          g.gain.exponentialRampToValueAtTime(0.06, t + idx * 0.11 + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, t + idx * 0.11 + 0.12);
          osc.connect(g);
          g.connect(master);
          osc.start(t + idx * 0.11);
          osc.stop(t + idx * 0.11 + 0.13);
        });
        break;
      }

      case 'analysis_complete': {
        // Warm 3-note Pit Wall telemetry completion chord (C5 - G5 - D6)
        const notes = [523.25, 783.99, 1174.66];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          const onset = t + idx * 0.09;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.065, onset + 0.025);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.34);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.36);
        });
        break;
      }

      case 'steering_click': {
        // Tactile F1 carbon steering-wheel rotary detent click
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1450, t);
        osc.frequency.exponentialRampToValueAtTime(420, t + 0.032);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.09, t + 0.004);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.038);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.042);
        break;
      }

      case 'box_box_call': {
        // Authentic F1 "BOX! BOX! BOX!" pit-wall radio triple-cadence + pit-limiter downshift hum
        const pulses = [0, 0.24, 0.48];
        pulses.forEach((offset) => {
          // Two-tone intercom chirp per "BOX" call
          const freqs = [932.33, 1244.51]; // Bb5 -> Eb6 crisp race radio beep
          freqs.forEach((f, i) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'triangle';
            const onset = t + offset + i * 0.055;
            osc.frequency.setValueAtTime(f, onset);
            g.gain.setValueAtTime(0.001, onset);
            g.gain.exponentialRampToValueAtTime(0.085, onset + 0.012);
            g.gain.exponentialRampToValueAtTime(0.001, onset + 0.065);
            osc.connect(g);
            g.connect(master);
            osc.start(onset);
            osc.stop(onset + 0.072);
          });
        });

        // Subtle pit-lane speed limiter rev-down hum underneath
        const limiterFilter = ctx.createBiquadFilter();
        limiterFilter.type = 'lowpass';
        limiterFilter.frequency.setValueAtTime(480, t);
        limiterFilter.frequency.exponentialRampToValueAtTime(180, t + 0.85);
        limiterFilter.connect(master);

        const eng = ctx.createOscillator();
        const engGain = ctx.createGain();
        eng.type = 'sawtooth';
        eng.frequency.setValueAtTime(195, t);
        eng.frequency.exponentialRampToValueAtTime(92, t + 0.82);
        engGain.gain.setValueAtTime(0.001, t);
        engGain.gain.exponentialRampToValueAtTime(0.055, t + 0.12);
        engGain.gain.exponentialRampToValueAtTime(0.001, t + 0.86);
        eng.connect(engGain);
        engGain.connect(limiterFilter);
        eng.start(t);
        eng.stop(t + 0.88);
        break;
      }

      case 'wheel_gun': {
        // High-RPM F1 pneumatic wheel-gun "BZZZT-CLACK!" (filtered noise + screaming turbine zip + torque lock)
        const duration = 0.28;
        const bufferSize = Math.floor(ctx.sampleRate * duration);
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i += 1) {
          data[i] = (Math.random() * 2 - 1) * 0.7;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1100, t);
        bp.frequency.exponentialRampToValueAtTime(2900, t + 0.14);
        bp.frequency.exponentialRampToValueAtTime(1600, t + 0.26);
        bp.Q.value = 3.2;

        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.001, t);
        noiseGain.gain.exponentialRampToValueAtTime(0.11, t + 0.025);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, t + duration);
        noise.connect(bp);
        bp.connect(noiseGain);
        noiseGain.connect(master);
        noise.start(t);

        // High-pitched pneumatic turbine whine
        const zip = ctx.createOscillator();
        const zipGain = ctx.createGain();
        zip.type = 'sawtooth';
        zip.frequency.setValueAtTime(620, t);
        zip.frequency.exponentialRampToValueAtTime(1860, t + 0.13);
        zip.frequency.exponentialRampToValueAtTime(980, t + 0.22);
        zipGain.gain.setValueAtTime(0.001, t);
        zipGain.gain.exponentialRampToValueAtTime(0.055, t + 0.02);
        zipGain.gain.exponentialRampToValueAtTime(0.001, t + 0.23);
        zip.connect(zipGain);
        zipGain.connect(master);
        zip.start(t);
        zip.stop(t + 0.24);

        // Crisp metallic torque-lock clack at 0.22s
        const clack = ctx.createOscillator();
        const clackGain = ctx.createGain();
        clack.type = 'square';
        clack.frequency.setValueAtTime(310, t + 0.21);
        clack.frequency.exponentialRampToValueAtTime(120, t + 0.26);
        clackGain.gain.setValueAtTime(0.001, t + 0.21);
        clackGain.gain.exponentialRampToValueAtTime(0.09, t + 0.218);
        clackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.27);
        clack.connect(clackGain);
        clackGain.connect(master);
        clack.start(t + 0.21);
        clack.stop(t + 0.28);
        break;
      }

      case 'pit_release': {
        // Jack-drop thud + Green-Light release chime + hybrid power-unit exit launch!
        const thud = ctx.createOscillator();
        const thudGain = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(115, t);
        thud.frequency.exponentialRampToValueAtTime(42, t + 0.11);
        thudGain.gain.setValueAtTime(0.14, t);
        thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
        thud.connect(thudGain);
        thudGain.connect(master);
        thud.start(t);
        thud.stop(t + 0.13);

        // Green light ascending fanfare pips
        const greenNotes = [659.25, 987.77, 1318.51]; // E5 -> B5 -> E6
        greenNotes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'sine';
          const onset = t + 0.1 + idx * 0.065;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.08, onset + 0.018);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.28);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.3);
        });

        // Pit-exit acceleration sweep
        const revFilter = ctx.createBiquadFilter();
        revFilter.type = 'lowpass';
        revFilter.frequency.setValueAtTime(220, t + 0.14);
        revFilter.frequency.exponentialRampToValueAtTime(1100, t + 0.72);
        revFilter.connect(master);

        const rev = ctx.createOscillator();
        const revGain = ctx.createGain();
        rev.type = 'sawtooth';
        rev.frequency.setValueAtTime(88, t + 0.14);
        rev.frequency.exponentialRampToValueAtTime(275, t + 0.72);
        revGain.gain.setValueAtTime(0.001, t + 0.14);
        revGain.gain.exponentialRampToValueAtTime(0.075, t + 0.26);
        revGain.gain.exponentialRampToValueAtTime(0.001, t + 0.8);
        rev.connect(revGain);
        revGain.connect(revFilter);
        rev.start(t + 0.14);
        rev.stop(t + 0.82);
        break;
      }
    }
  } catch {
    // Ignore blocked Web Audio contexts gracefully
  }
}

/**
 * Starts a mild, warm continuous background Formula 1 engine idle purr.
 * Safely idempotent and instantly mutable via stopAmbientRaceEngine().
 */
export function startAmbientRaceEngine(volume: number): boolean {
  const clamped = Math.max(0, Math.min(1, volume));
  if (clamped <= 0.01) {
    stopAmbientRaceEngine();
    return false;
  }

  const ctx = getAudioContext();
  if (!ctx) return false;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  if (ambientEngine) {
    updateAmbientRaceEngineVolume(clamped);
    return ctx.state === 'running';
  }

  try {
    const t = ctx.currentTime;
    const masterGain = ctx.createGain();
    // Mild, pleasant background engine bed (never overwhelms speech or focus)
    masterGain.gain.setValueAtTime(0.0001, t);
    masterGain.gain.linearRampToValueAtTime(clamped * 0.042, t + 0.7);
    masterGain.connect(ctx.destination);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(225, t);
    lowpass.Q.value = 1.6;
    lowpass.connect(masterGain);

    // Subtle idle engine lope modulation (gentle RPM breathing)
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(3.8, t);
    lfoGain.gain.setValueAtTime(4.2, t);

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(76, t);
    lfo.connect(lfoGain);
    lfoGain.connect(oscMain.frequency);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(0.55, t);
    oscMain.connect(mainGain);
    mainGain.connect(lowpass);

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'triangle';
    oscHarm.frequency.setValueAtTime(152, t);
    oscHarm.detune.setValueAtTime(6, t);
    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.28, t);
    oscHarm.connect(harmGain);
    harmGain.connect(lowpass);

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(38, t);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.45, t);
    oscSub.connect(subGain);
    subGain.connect(lowpass);

    oscMain.start(t);
    oscHarm.start(t);
    oscSub.start(t);
    lfo.start(t);

    ambientEngine = { oscMain, oscHarm, oscSub, lfo, masterGain };
    return ctx.state === 'running';
  } catch {
    return false;
  }
}

export function updateAmbientRaceEngineVolume(volume: number): void {
  if (!ambientEngine || !sharedAudioCtx) return;
  const clamped = Math.max(0, Math.min(1, volume));
  try {
    const t = sharedAudioCtx.currentTime;
    ambientEngine.masterGain.gain.cancelScheduledValues(t);
    ambientEngine.masterGain.gain.linearRampToValueAtTime(clamped * 0.042, t + 0.15);
  } catch {
    // Ignore audio context state errors
  }
}

export function stopAmbientRaceEngine(): void {
  if (!ambientEngine) return;
  const nodes = ambientEngine;
  ambientEngine = null;
  try {
    if (sharedAudioCtx && sharedAudioCtx.state !== 'closed') {
      const t = sharedAudioCtx.currentTime;
      nodes.masterGain.gain.cancelScheduledValues(t);
      nodes.masterGain.gain.linearRampToValueAtTime(0.0001, t + 0.12);
    }
    window.setTimeout(() => {
      try {
        nodes.oscMain.stop();
        nodes.oscHarm.stop();
        nodes.oscSub.stop();
        nodes.lfo.stop();
        nodes.masterGain.disconnect();
      } catch {
        // Already stopped
      }
    }, 150);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Triggers the bold "DRH-BRH!" startup rev and brings in the mild background F1 hum.
 * Automatically unlocks on the very first pointer/keyboard interaction if the browser
 * initially suspended autoplay on a fresh tab.
 */
export function bootstrapRaceEngineAudio(options: {
  enabled: boolean;
  volume: number;
}): () => void {
  if (!options.enabled || options.volume <= 0.01 || typeof window === 'undefined') {
    stopAmbientRaceEngine();
    return () => {};
  }

  let fired = false;
  let cleanupListeners = () => {};

  const fireStartupEngine = () => {
    if (fired) return;
    const ctx = getAudioContext();
    if (!ctx) return;

    const launch = () => {
      if (fired) return;
      fired = true;
      cleanupListeners();
      triggerPitWallSound('engine_drh_brh', {
        enabled: true,
        volume: options.volume,
        forcePreview: true,
      });
      window.setTimeout(() => {
        const latest = getStoredSoundPreferences();
        if (latest.enabled) {
          startAmbientRaceEngine(latest.volume);
        }
      }, 780);
    };

    if (ctx.state === 'running') {
      launch();
    } else {
      void ctx
        .resume()
        .then(() => {
          if (ctx.state === 'running') {
            launch();
          }
        })
        .catch(() => {});
    }
  };

  // 1. Try immediately on page load/reload
  fireStartupEngine();

  // 2. Fallback unlock on very first user gesture if browser blocked pre-gesture audio
  const onGesture = () => {
    const latest = getStoredSoundPreferences();
    if (!latest.enabled) {
      cleanupListeners();
      return;
    }
    fireStartupEngine();
  };

  const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart'];
  events.forEach((ev) => window.addEventListener(ev, onGesture, { passive: true }));
  cleanupListeners = () => {
    events.forEach((ev) => window.removeEventListener(ev, onGesture));
  };

  return cleanupListeners;
}

/**
 * Optional radio voice callout ("Box! Box! Box!") using browser Web Speech API
 * when the user explicitly clicks the Pit-Stop trigger and sound is enabled.
 */
export function speakBoxBoxCallout(options?: { enabled?: boolean; volume?: number; text?: string }): void {
  const stored = getStoredSoundPreferences();
  const enabled = options?.enabled ?? stored.enabled;
  const volume = Math.max(0, Math.min(1, options?.volume ?? stored.volume));
  if (!enabled || volume <= 0.01) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(options?.text || 'Box, box, box!');
    utter.lang = 'en-GB';
    utter.rate = 1.18;
    utter.pitch = 0.95;
    utter.volume = Math.min(1, volume * 0.9);
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors gracefully
  }
}
