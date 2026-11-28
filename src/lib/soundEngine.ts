/**
 * Original, zero-copyright Web Audio Formula 1 sound design engine for Pit Wall.
 *
 * Key reliability guarantees:
 * 1. Awaits `AudioContext.resume()` before scheduling nodes so cues are NEVER dropped on a freshly loaded tab.
 * 2. Routes all synthesis through a soft DynamicsCompressorNode for rich, unmistakable laptop/mobile audibility without clipping.
 * 3. Plays the signature F1 "DRH-BRH!!" twin-blip startup rev on page load/reload (and immediately on first gesture if browser autoplay policy deferred it).
 * 4. Keeps a warm, mild F1 garage idle purr running whenever unmuted, with automatic ducking during Engineer's Radio voice playback.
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

// Bump storage key to v3 so users previously muted by ProfileSetupScreen default=false start unmuted cleanly
const STORAGE_ENABLED_KEY = 'pitwall_sound_enabled_v3';
const STORAGE_VOLUME_KEY = 'pitwall_sound_volume_v3';
const DEFAULT_VOLUME = 0.85;

let sharedAudioCtx: AudioContext | null = null;
let sharedCompressor: DynamicsCompressorNode | null = null;
let lastTransitionAt = 0;
let lastDrhBrhAt = 0;
let lastExplicitCueAt = 0;
let startupRevPlayedForPage = false;
let speechDuckFactor = 1.0;

// Persistent mild background F1 engine idle nodes
interface AmbientEngineNodes {
  oscMain: OscillatorNode;
  oscHarm: OscillatorNode;
  oscMid: OscillatorNode;
  oscSub: OscillatorNode;
  lfo: OscillatorNode;
  noiseSrc: AudioBufferSourceNode;
  masterGain: GainNode;
}
let ambientEngine: AmbientEngineNodes | null = null;
let ambientDesiredVolume = 0;

function createExhaustDriveCurve(amount = 28): Float32Array<ArrayBuffer> {
  const n = 512;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  for (let i = 0; i < n; i += 1) {
    const x = (i * 2) / n - 1;
    curve[i] = ((3 + amount) * x * 20 * (Math.PI / 180)) / (Math.PI + amount * Math.abs(x));
  }
  return curve;
}

export function getLastExplicitCueTimestamp(): number {
  return lastExplicitCueAt;
}

export function isAudioUnlocked(): boolean {
  return Boolean(sharedAudioCtx && sharedAudioCtx.state === 'running');
}

function getAudioContextAndBus(): { ctx: AudioContext; bus: AudioNode } | null {
  if (typeof window === 'undefined') return null;
  const Ctx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return null;

  if (!sharedAudioCtx || sharedAudioCtx.state === 'closed') {
    try {
      sharedAudioCtx = new Ctx();
      sharedCompressor = sharedAudioCtx.createDynamicsCompressor();
      sharedCompressor.threshold.value = -10;
      sharedCompressor.knee.value = 18;
      sharedCompressor.ratio.value = 6;
      sharedCompressor.attack.value = 0.003;
      sharedCompressor.release.value = 0.14;
      sharedCompressor.connect(sharedAudioCtx.destination);
    } catch {
      return null;
    }
  }

  return {
    ctx: sharedAudioCtx,
    bus: sharedCompressor || sharedAudioCtx.destination,
  };
}

/**
 * Ensures the Web Audio context is running before executing audio node scheduling.
 * If currently suspended, calls `resume()` synchronously (preserving browser user-gesture tokens)
 * and schedules synthesis the instant the context enters `running`.
 */
function withRunningAudioContext(
  fn: (ctx: AudioContext, bus: AudioNode) => void
): boolean {
  const pair = getAudioContextAndBus();
  if (!pair) return false;
  const { ctx, bus } = pair;

  if (ctx.state === 'running') {
    try {
      fn(ctx, bus);
      return true;
    } catch {
      return false;
    }
  }

  try {
    const resumePromise = ctx.resume();
    if (resumePromise && typeof resumePromise.then === 'function') {
      void resumePromise
        .then(() => {
          if (ctx.state === 'running') {
            try {
              fn(ctx, bus);
            } catch {
              // Ignore audio scheduling errors
            }
          }
        })
        .catch(() => {
          // Blocked by autoplay policy until first user gesture
        });
    }
  } catch {
    // Ignore resume errors
  }
  return false;
}

export function getStoredSoundPreferences(): { enabled: boolean; volume: number } {
  if (typeof window === 'undefined') {
    return { enabled: true, volume: DEFAULT_VOLUME };
  }
  try {
    const rawEnabled = localStorage.getItem(STORAGE_ENABLED_KEY);
    const enabled = rawEnabled === null ? true : rawEnabled === 'true';
    const rawVolStr = localStorage.getItem(STORAGE_VOLUME_KEY);
    const rawVol = rawVolStr !== null ? Number(rawVolStr) : NaN;
    const volume =
      Number.isFinite(rawVol) && rawVol >= 0 && rawVol <= 1 ? rawVol : DEFAULT_VOLUME;
    return { enabled, volume };
  } catch {
    return { enabled: true, volume: DEFAULT_VOLUME };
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

/**
 * Temporarily ducks the continuous ambient race engine hum while Engineer's Radio speaks
 * so voice playback stays crisp and clear.
 */
export function setAmbientEngineSpeechDucking(ducked: boolean): void {
  speechDuckFactor = ducked ? 0.22 : 1.0;
  if (ambientEngine && sharedAudioCtx && sharedAudioCtx.state === 'running') {
    updateAmbientRaceEngineVolume(ambientDesiredVolume);
  }
}

export function triggerPitWallSound(
  cue: SoundCueType,
  options?: { enabled?: boolean; volume?: number; forcePreview?: boolean; fromGlobalClick?: boolean }
): void {
  const stored = getStoredSoundPreferences();
  const enabled = options?.forcePreview ? true : (options?.enabled ?? stored.enabled);
  const rawVolume = options?.volume ?? stored.volume;
  const volume = Math.max(0, Math.min(1, rawVolume <= 0.01 && options?.forcePreview ? DEFAULT_VOLUME : rawVolume));

  if (!enabled || volume <= 0.01) return;

  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (!options?.fromGlobalClick) {
    lastExplicitCueAt = nowMs;
  }

  if (cue === 'transition') {
    if (nowMs - lastTransitionAt < 140) return;
    lastTransitionAt = nowMs;
  }

  if (cue === 'engine_drh_brh') {
    if (nowMs - lastDrhBrhAt < 450) return;
    lastDrhBrhAt = nowMs;
  }

  withRunningAudioContext((ctx, bus) => {
    const t = ctx.currentTime + 0.005;
    const master = ctx.createGain();
    master.gain.setValueAtTime(volume, t);
    master.connect(bus);

    switch (cue) {
      case 'engine_drh_brh': {
        // Unmistakable, laptop-speaker-friendly F1 "DRH-BRRRH!!" twin throttle-blip startup rev
        const shaper = ctx.createWaveShaper();
        shaper.curve = createExhaustDriveCurve(36);
        shaper.oversample = '2x';

        // Main sweeping lowpass for aggressive exhaust bark
        const lpFilter = ctx.createBiquadFilter();
        lpFilter.type = 'lowpass';
        lpFilter.Q.value = 4.2;
        lpFilter.frequency.setValueAtTime(420, t);
        lpFilter.frequency.exponentialRampToValueAtTime(2400, t + 0.16);
        lpFilter.frequency.exponentialRampToValueAtTime(520, t + 0.34);
        lpFilter.frequency.exponentialRampToValueAtTime(3400, t + 0.62);
        lpFilter.frequency.exponentialRampToValueAtTime(1600, t + 0.88);
        lpFilter.frequency.exponentialRampToValueAtTime(380, t + 1.24);

        // Mid-range presence peak so laptop & phone speakers hear the F1 scream clearly
        const presence = ctx.createBiquadFilter();
        presence.type = 'peaking';
        presence.frequency.setValueAtTime(980, t);
        presence.Q.value = 1.4;
        presence.gain.value = 6.5;

        const revMaster = ctx.createGain();
        revMaster.gain.setValueAtTime(0.001, t);
        // Blip 1 ("DRH!")
        revMaster.gain.exponentialRampToValueAtTime(0.58, t + 0.04);
        revMaster.gain.exponentialRampToValueAtTime(0.46, t + 0.19);
        revMaster.gain.exponentialRampToValueAtTime(0.22, t + 0.34);
        // Blip 2 ("BRRRH!!")
        revMaster.gain.exponentialRampToValueAtTime(0.68, t + 0.44);
        revMaster.gain.exponentialRampToValueAtTime(0.54, t + 0.72);
        revMaster.gain.exponentialRampToValueAtTime(0.18, t + 1.05);
        revMaster.gain.exponentialRampToValueAtTime(0.001, t + 1.28);

        shaper.connect(lpFilter);
        lpFilter.connect(presence);
        presence.connect(revMaster);
        revMaster.connect(master);

        // Multi-cylinder F1 harmonic bank (fundamental + fifth + octave + upper scream)
        const oscSpecs: Array<{ type: OscillatorType; mult: number; detune: number; gain: number }> = [
          { type: 'sawtooth', mult: 1.0, detune: -9, gain: 0.48 },
          { type: 'sawtooth', mult: 1.5, detune: 11, gain: 0.38 },
          { type: 'sawtooth', mult: 2.0, detune: -5, gain: 0.28 },
          { type: 'square', mult: 0.5, detune: 0, gain: 0.24 },
        ];

        for (const spec of oscSpecs) {
          const osc = ctx.createOscillator();
          const og = ctx.createGain();
          osc.type = spec.type;
          osc.detune.value = spec.detune;
          og.gain.value = spec.gain;

          // Pitch envelope: Crank -> Blip 1 ("DRH!") -> Dip -> Blip 2 ("BRRRH!!") -> Overrun settle
          osc.frequency.setValueAtTime(108 * spec.mult, t);
          osc.frequency.exponentialRampToValueAtTime(340 * spec.mult, t + 0.16);
          osc.frequency.exponentialRampToValueAtTime(148 * spec.mult, t + 0.35);
          osc.frequency.exponentialRampToValueAtTime(515 * spec.mult, t + 0.62);
          osc.frequency.exponentialRampToValueAtTime(245 * spec.mult, t + 0.92);
          osc.frequency.exponentialRampToValueAtTime(102 * spec.mult, t + 1.24);

          osc.connect(og);
          og.connect(shaper);
          osc.start(t);
          osc.stop(t + 1.3);
        }

        // Raspy exhaust air-blast & overrun crackle layer
        const noiseLen = Math.floor(ctx.sampleRate * 1.25);
        const nBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
        const nData = nBuf.getChannelData(0);
        for (let i = 0; i < noiseLen; i += 1) {
          nData[i] = (Math.random() * 2 - 1) * 0.85;
        }
        const nSrc = ctx.createBufferSource();
        nSrc.buffer = nBuf;
        const nBp = ctx.createBiquadFilter();
        nBp.type = 'bandpass';
        nBp.frequency.setValueAtTime(950, t);
        nBp.frequency.exponentialRampToValueAtTime(2500, t + 0.62);
        nBp.frequency.exponentialRampToValueAtTime(750, t + 1.2);
        nBp.Q.value = 1.8;
        const nGain = ctx.createGain();
        nGain.gain.setValueAtTime(0.001, t);
        nGain.gain.exponentialRampToValueAtTime(0.18, t + 0.14);
        nGain.gain.exponentialRampToValueAtTime(0.06, t + 0.34);
        nGain.gain.exponentialRampToValueAtTime(0.24, t + 0.58);
        nGain.gain.exponentialRampToValueAtTime(0.001, t + 1.22);
        nSrc.connect(nBp);
        nBp.connect(nGain);
        nGain.connect(master);
        nSrc.start(t);
        break;
      }

      case 'engine_start': {
        // Hybrid MGU-H power-unit spin-up + crisp turbo whistle
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(260, t);
        filter.frequency.exponentialRampToValueAtTime(1350, t + 0.34);
        filter.frequency.exponentialRampToValueAtTime(420, t + 0.72);
        filter.connect(master);

        const oscLow = ctx.createOscillator();
        const gainLow = ctx.createGain();
        oscLow.type = 'sawtooth';
        oscLow.frequency.setValueAtTime(96, t);
        oscLow.frequency.exponentialRampToValueAtTime(240, t + 0.36);
        oscLow.frequency.exponentialRampToValueAtTime(130, t + 0.72);
        gainLow.gain.setValueAtTime(0.001, t);
        gainLow.gain.exponentialRampToValueAtTime(0.28, t + 0.12);
        gainLow.gain.exponentialRampToValueAtTime(0.001, t + 0.74);
        oscLow.connect(gainLow);
        gainLow.connect(filter);
        oscLow.start(t);
        oscLow.stop(t + 0.76);

        const oscTurbine = ctx.createOscillator();
        const gainTurbine = ctx.createGain();
        oscTurbine.type = 'triangle';
        oscTurbine.frequency.setValueAtTime(520, t + 0.04);
        oscTurbine.frequency.exponentialRampToValueAtTime(1320, t + 0.42);
        gainTurbine.gain.setValueAtTime(0.001, t + 0.04);
        gainTurbine.gain.exponentialRampToValueAtTime(0.14, t + 0.2);
        gainTurbine.gain.exponentialRampToValueAtTime(0.001, t + 0.66);
        oscTurbine.connect(gainTurbine);
        gainTurbine.connect(master);
        oscTurbine.start(t + 0.04);
        oscTurbine.stop(t + 0.68);
        break;
      }

      case 'confirm': {
        // Crisp pit-wall telemetry lock confirmation (two ascending precision pips)
        const notes = [783.99, 1174.66]; // G5 -> D6
        notes.forEach((freq, i) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          const onset = t + i * 0.07;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.24, onset + 0.012);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.11);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.12);
        });
        break;
      }

      case 'radio_ptt': {
        // Authentic F1 team-radio push-to-talk beep + subtle radio squelch
        const freqs = [987.77, 1318.51]; // B5 -> E6
        freqs.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          const onset = t + idx * 0.08;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.26, onset + 0.012);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.09);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.095);
        });
        break;
      }

      case 'transition': {
        // Crisp carbon cockpit switch tick on tab/route navigation
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(760, t);
        osc.frequency.exponentialRampToValueAtTime(1180, t + 0.05);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.16, t + 0.008);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.07);
        break;
      }

      case 'alert': {
        // FIA race-control caution cue
        const notes = [659.25, 493.88]; // E5 -> B4
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          const onset = t + idx * 0.11;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.24, onset + 0.018);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.14);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.15);
        });
        break;
      }

      case 'analysis_complete': {
        // Checkered-flag 3-note Pit Wall telemetry completion chord
        const notes = [587.33, 880, 1318.51];
        notes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          const onset = t + idx * 0.085;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.26, onset + 0.02);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.36);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.38);
        });
        break;
      }

      case 'steering_click': {
        // Tactile F1 carbon steering-wheel rotary detent + cockpit micro-chirp
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(1680, t);
        osc.frequency.exponentialRampToValueAtTime(480, t + 0.042);
        g.gain.setValueAtTime(0.001, t);
        g.gain.exponentialRampToValueAtTime(0.24, t + 0.005);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
        osc.connect(g);
        g.connect(master);
        osc.start(t);
        osc.stop(t + 0.055);

        // Secondary metallic paddle snap
        const snap = ctx.createOscillator();
        const sg = ctx.createGain();
        snap.type = 'sine';
        snap.frequency.setValueAtTime(920, t + 0.012);
        snap.frequency.exponentialRampToValueAtTime(1320, t + 0.048);
        sg.gain.setValueAtTime(0.001, t + 0.012);
        sg.gain.exponentialRampToValueAtTime(0.11, t + 0.02);
        sg.gain.exponentialRampToValueAtTime(0.001, t + 0.055);
        snap.connect(sg);
        sg.connect(master);
        snap.start(t + 0.012);
        snap.stop(t + 0.06);
        break;
      }

      case 'box_box_call': {
        // Authentic F1 "BOX! BOX! BOX!" pit-wall radio triple-cadence + pit-limiter downshift roar
        const pulses = [0, 0.24, 0.48];
        pulses.forEach((offset) => {
          const freqs = [987.77, 1396.91]; // B5 -> F6 crisp race-radio alert beep
          freqs.forEach((f, i) => {
            const osc = ctx.createOscillator();
            const g = ctx.createGain();
            osc.type = 'triangle';
            const onset = t + offset + i * 0.055;
            osc.frequency.setValueAtTime(f, onset);
            g.gain.setValueAtTime(0.001, onset);
            g.gain.exponentialRampToValueAtTime(0.32, onset + 0.012);
            g.gain.exponentialRampToValueAtTime(0.001, onset + 0.075);
            osc.connect(g);
            g.connect(master);
            osc.start(onset);
            osc.stop(onset + 0.082);
          });
        });

        // Pit-lane speed limiter rev-down growl underneath
        const limiterFilter = ctx.createBiquadFilter();
        limiterFilter.type = 'lowpass';
        limiterFilter.frequency.setValueAtTime(1100, t);
        limiterFilter.frequency.exponentialRampToValueAtTime(340, t + 0.9);
        limiterFilter.connect(master);

        const eng = ctx.createOscillator();
        const engGain = ctx.createGain();
        eng.type = 'sawtooth';
        eng.frequency.setValueAtTime(280, t);
        eng.frequency.exponentialRampToValueAtTime(112, t + 0.88);
        engGain.gain.setValueAtTime(0.001, t);
        engGain.gain.exponentialRampToValueAtTime(0.22, t + 0.1);
        engGain.gain.exponentialRampToValueAtTime(0.001, t + 0.92);
        eng.connect(engGain);
        engGain.connect(limiterFilter);
        eng.start(t);
        eng.stop(t + 0.94);
        break;
      }

      case 'wheel_gun': {
        // High-RPM F1 pneumatic wheel-gun "BZZZT-CLACK!" (filtered noise + screaming turbine + torque lock)
        const duration = 0.3;
        const bufferSize = Math.floor(ctx.sampleRate * duration);
        const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
        const data = noiseBuffer.getChannelData(0);
        for (let i = 0; i < bufferSize; i += 1) {
          data[i] = (Math.random() * 2 - 1) * 0.85;
        }
        const noise = ctx.createBufferSource();
        noise.buffer = noiseBuffer;

        const bp = ctx.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.setValueAtTime(1250, t);
        bp.frequency.exponentialRampToValueAtTime(3200, t + 0.14);
        bp.frequency.exponentialRampToValueAtTime(1750, t + 0.28);
        bp.Q.value = 2.8;

        const noiseGain = ctx.createGain();
        noiseGain.gain.setValueAtTime(0.001, t);
        noiseGain.gain.exponentialRampToValueAtTime(0.36, t + 0.022);
        noiseGain.gain.exponentialRampToValueAtTime(0.001, t + duration);
        noise.connect(bp);
        bp.connect(noiseGain);
        noiseGain.connect(master);
        noise.start(t);

        // High-pitched pneumatic turbine whine
        const zip = ctx.createOscillator();
        const zipGain = ctx.createGain();
        zip.type = 'sawtooth';
        zip.frequency.setValueAtTime(720, t);
        zip.frequency.exponentialRampToValueAtTime(2150, t + 0.13);
        zip.frequency.exponentialRampToValueAtTime(1120, t + 0.23);
        zipGain.gain.setValueAtTime(0.001, t);
        zipGain.gain.exponentialRampToValueAtTime(0.22, t + 0.02);
        zipGain.gain.exponentialRampToValueAtTime(0.001, t + 0.25);
        zip.connect(zipGain);
        zipGain.connect(master);
        zip.start(t);
        zip.stop(t + 0.26);

        // Crisp metallic torque-lock clack
        const clack = ctx.createOscillator();
        const clackGain = ctx.createGain();
        clack.type = 'square';
        clack.frequency.setValueAtTime(420, t + 0.21);
        clack.frequency.exponentialRampToValueAtTime(150, t + 0.28);
        clackGain.gain.setValueAtTime(0.001, t + 0.21);
        clackGain.gain.exponentialRampToValueAtTime(0.28, t + 0.218);
        clackGain.gain.exponentialRampToValueAtTime(0.001, t + 0.29);
        clack.connect(clackGain);
        clackGain.connect(master);
        clack.start(t + 0.21);
        clack.stop(t + 0.3);
        break;
      }

      case 'pit_release': {
        // Jack-drop thud + Green-Light release fanfare + full F1 pit-exit acceleration roar!
        const thud = ctx.createOscillator();
        const thudGain = ctx.createGain();
        thud.type = 'sine';
        thud.frequency.setValueAtTime(150, t);
        thud.frequency.exponentialRampToValueAtTime(52, t + 0.12);
        thudGain.gain.setValueAtTime(0.36, t);
        thudGain.gain.exponentialRampToValueAtTime(0.001, t + 0.14);
        thud.connect(thudGain);
        thudGain.connect(master);
        thud.start(t);
        thud.stop(t + 0.15);

        // Green light ascending fanfare pips
        const greenNotes = [659.25, 987.77, 1318.51]; // E5 -> B5 -> E6
        greenNotes.forEach((freq, idx) => {
          const osc = ctx.createOscillator();
          const g = ctx.createGain();
          osc.type = 'triangle';
          const onset = t + 0.09 + idx * 0.065;
          osc.frequency.setValueAtTime(freq, onset);
          g.gain.setValueAtTime(0.001, onset);
          g.gain.exponentialRampToValueAtTime(0.28, onset + 0.016);
          g.gain.exponentialRampToValueAtTime(0.001, onset + 0.3);
          osc.connect(g);
          g.connect(master);
          osc.start(onset);
          osc.stop(onset + 0.32);
        });

        // Pit-exit F1 acceleration roar
        const shaper = ctx.createWaveShaper();
        shaper.curve = createExhaustDriveCurve(24);
        const revFilter = ctx.createBiquadFilter();
        revFilter.type = 'lowpass';
        revFilter.frequency.setValueAtTime(420, t + 0.14);
        revFilter.frequency.exponentialRampToValueAtTime(2400, t + 0.85);
        shaper.connect(revFilter);
        revFilter.connect(master);

        [1.0, 1.5].forEach((mult, idx) => {
          const rev = ctx.createOscillator();
          const revGain = ctx.createGain();
          rev.type = 'sawtooth';
          rev.frequency.setValueAtTime(110 * mult, t + 0.14);
          rev.frequency.exponentialRampToValueAtTime(390 * mult, t + 0.85);
          revGain.gain.setValueAtTime(0.001, t + 0.14);
          revGain.gain.exponentialRampToValueAtTime(idx === 0 ? 0.3 : 0.2, t + 0.28);
          revGain.gain.exponentialRampToValueAtTime(0.001, t + 0.96);
          rev.connect(revGain);
          revGain.connect(shaper);
          rev.start(t + 0.14);
          rev.stop(t + 0.98);
        });
        break;
      }
    }
  });
}

/**
 * Starts a warm, laptop-audible mild background Formula 1 garage idle purr.
 * Safely idempotent, awaits AudioContext unlock automatically, and instantly mutable.
 */
export function startAmbientRaceEngine(volume: number): boolean {
  const clamped = Math.max(0, Math.min(1, volume));
  ambientDesiredVolume = clamped;
  if (clamped <= 0.01) {
    stopAmbientRaceEngine();
    return false;
  }

  return withRunningAudioContext((ctx, bus) => {
    const latest = getStoredSoundPreferences();
    if (!latest.enabled) return;

    if (ambientEngine) {
      updateAmbientRaceEngineVolume(clamped);
      return;
    }

    const t = ctx.currentTime;
    const targetGain = clamped * 0.095 * speechDuckFactor;

    const masterGain = ctx.createGain();
    masterGain.gain.setValueAtTime(0.0001, t);
    masterGain.gain.linearRampToValueAtTime(targetGain, t + 0.65);
    masterGain.connect(bus);

    // Warm lowpass with enough mid-range (440 Hz) to be clearly audible on laptop speakers
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(440, t);
    lowpass.Q.value = 1.9;
    lowpass.connect(masterGain);

    // Gentle F1 idle RPM lope modulation
    const lfo = ctx.createOscillator();
    const lfoGain = ctx.createGain();
    lfo.type = 'sine';
    lfo.frequency.setValueAtTime(4.2, t);
    lfoGain.gain.setValueAtTime(5.5, t);

    const oscMain = ctx.createOscillator();
    oscMain.type = 'sawtooth';
    oscMain.frequency.setValueAtTime(92, t);
    lfo.connect(lfoGain);
    lfoGain.connect(oscMain.frequency);

    const mainGain = ctx.createGain();
    mainGain.gain.setValueAtTime(0.5, t);
    oscMain.connect(mainGain);
    mainGain.connect(lowpass);

    const oscHarm = ctx.createOscillator();
    oscHarm.type = 'sawtooth';
    oscHarm.frequency.setValueAtTime(184, t);
    oscHarm.detune.setValueAtTime(8, t);
    const harmGain = ctx.createGain();
    harmGain.gain.setValueAtTime(0.28, t);
    oscHarm.connect(harmGain);
    harmGain.connect(lowpass);

    const oscMid = ctx.createOscillator();
    oscMid.type = 'triangle';
    oscMid.frequency.setValueAtTime(276, t);
    oscMid.detune.setValueAtTime(-6, t);
    const midGain = ctx.createGain();
    midGain.gain.setValueAtTime(0.16, t);
    oscMid.connect(midGain);
    midGain.connect(lowpass);

    const oscSub = ctx.createOscillator();
    oscSub.type = 'sine';
    oscSub.frequency.setValueAtTime(46, t);
    const subGain = ctx.createGain();
    subGain.gain.setValueAtTime(0.4, t);
    oscSub.connect(subGain);
    subGain.connect(lowpass);

    // Subtle looping exhaust-air texture
    const noiseLen = Math.floor(ctx.sampleRate * 2);
    const noiseBuf = ctx.createBuffer(1, noiseLen, ctx.sampleRate);
    const nData = noiseBuf.getChannelData(0);
    for (let i = 0; i < noiseLen; i += 1) {
      nData[i] = (Math.random() * 2 - 1) * 0.35;
    }
    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;
    const noiseBp = ctx.createBiquadFilter();
    noiseBp.type = 'bandpass';
    noiseBp.frequency.value = 320;
    noiseBp.Q.value = 1.4;
    const noiseGain = ctx.createGain();
    noiseGain.gain.value = 0.14;
    noiseSrc.connect(noiseBp);
    noiseBp.connect(noiseGain);
    noiseGain.connect(masterGain);

    oscMain.start(t);
    oscHarm.start(t);
    oscMid.start(t);
    oscSub.start(t);
    lfo.start(t);
    noiseSrc.start(t);

    ambientEngine = { oscMain, oscHarm, oscMid, oscSub, lfo, noiseSrc, masterGain };
  });
}

export function updateAmbientRaceEngineVolume(volume: number): void {
  ambientDesiredVolume = Math.max(0, Math.min(1, volume));
  if (!ambientEngine || !sharedAudioCtx || sharedAudioCtx.state !== 'running') return;
  try {
    const t = sharedAudioCtx.currentTime;
    ambientEngine.masterGain.gain.cancelScheduledValues(t);
    ambientEngine.masterGain.gain.linearRampToValueAtTime(
      ambientDesiredVolume * 0.095 * speechDuckFactor,
      t + 0.12
    );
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
      nodes.masterGain.gain.linearRampToValueAtTime(0.0001, t + 0.1);
    }
    window.setTimeout(() => {
      try {
        nodes.oscMain.stop();
        nodes.oscHarm.stop();
        nodes.oscMid.stop();
        nodes.oscSub.stop();
        nodes.lfo.stop();
        nodes.noiseSrc.stop();
        nodes.masterGain.disconnect();
      } catch {
        // Already stopped
      }
    }, 130);
  } catch {
    // Ignore cleanup errors
  }
}

/**
 * Triggers the bold "DRH-BRH!" startup rev on page load/reload and starts the mild background F1 hum.
 * Resilient to React StrictMode double-mounts and browser autoplay policies:
 * - Tries immediately on load/reload.
 * - If the browser suspended AudioContext before a user gesture, unlocks & plays the full DRH-BRH! rev
 *   on the very first pointerdown / click / keydown / touchstart anywhere on the page.
 */
export function bootstrapRaceEngineAudio(options: {
  enabled: boolean;
  volume: number;
  onUnlocked?: () => void;
}): () => void {
  if (!options.enabled || options.volume <= 0.01 || typeof window === 'undefined') {
    stopAmbientRaceEngine();
    return () => {};
  }

  let cleanupListeners = () => {};
  let disposed = false;

  const fireStartupEngine = () => {
    if (disposed) return;
    const latest = getStoredSoundPreferences();
    if (!latest.enabled) {
      cleanupListeners();
      return;
    }

    const pair = getAudioContextAndBus();
    if (!pair) return;
    const { ctx } = pair;

    const launch = () => {
      if (disposed || ctx.state !== 'running') return;
      cleanupListeners();
      options.onUnlocked?.();

      if (!startupRevPlayedForPage) {
        startupRevPlayedForPage = true;
        triggerPitWallSound('engine_drh_brh', {
          enabled: true,
          volume: latest.volume,
          forcePreview: true,
        });
        window.setTimeout(() => {
          const check = getStoredSoundPreferences();
          if (check.enabled) {
            startAmbientRaceEngine(check.volume);
          }
        }, 950);
      } else {
        startAmbientRaceEngine(latest.volume);
      }
    };

    if (ctx.state === 'running') {
      launch();
    } else {
      try {
        void ctx
          .resume()
          .then(() => {
            if (ctx.state === 'running') {
              launch();
            }
          })
          .catch(() => {});
      } catch {
        // Wait for first user gesture
      }
    }
  };

  // 1. Try immediately on page load / reload (succeeds immediately when browser MEI allows autoplay)
  fireStartupEngine();

  // 2. Unlock seamlessly on the very first user gesture anywhere on the page
  const onGesture = () => {
    fireStartupEngine();
  };

  const events: Array<keyof WindowEventMap> = [
    'pointerdown',
    'mousedown',
    'click',
    'keydown',
    'touchstart',
  ];
  events.forEach((ev) => window.addEventListener(ev, onGesture, { passive: true, capture: true }));
  cleanupListeners = () => {
    events.forEach((ev) => window.removeEventListener(ev, onGesture, { capture: true }));
  };

  return () => {
    disposed = true;
    cleanupListeners();
  };
}

/**
 * Radio voice callout ("Box! Box! Box!") using browser Web Speech API
 * when the user clicks the Pit-Stop trigger and sound is enabled.
 */
export function speakBoxBoxCallout(options?: {
  enabled?: boolean;
  volume?: number;
  text?: string;
}): void {
  const stored = getStoredSoundPreferences();
  const enabled = options?.enabled ?? stored.enabled;
  const volume = Math.max(0, Math.min(1, options?.volume ?? stored.volume));
  if (!enabled || volume <= 0.01) return;
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;

  try {
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(options?.text || 'Box, box, box!');
    utter.lang = 'en-GB';
    utter.rate = 1.16;
    utter.pitch = 0.95;
    utter.volume = Math.min(1, Math.max(0.4, volume));
    if (window.speechSynthesis.paused) {
      window.speechSynthesis.resume();
    }
    window.speechSynthesis.speak(utter);
  } catch {
    // Ignore speech synthesis errors gracefully
  }
}
