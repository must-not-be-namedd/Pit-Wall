/**
 * Original, user-triggered Web Audio race-engineer radio chime and optional Speech Synthesis debrief.
 * Strictly user-triggered — NEVER autoplays.
 */

export function playRadioTelemetryChime(): void {
  if (typeof window === 'undefined') return;
  const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    // Two clean pit-wall intercom tones (880 Hz -> 1175 Hz)
    const freqs = [880, 1174.66];
    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, now + idx * 0.11);
      gain.gain.setValueAtTime(0.001, now + idx * 0.11);
      gain.gain.exponentialRampToValueAtTime(0.08, now + idx * 0.11 + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + idx * 0.11 + 0.1);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + idx * 0.11);
      osc.stop(now + idx * 0.11 + 0.11);
    });

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 500);
  } catch {
    // Ignore blocked audio context
  }
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function stopRadioDebrief(): void {
  if (isSpeechSupported()) {
    window.speechSynthesis.cancel();
  }
}

export function speakRadioDebrief(params: {
  text: string;
  language: 'en' | 'hi';
  soundEnabled: boolean;
  onEnd?: () => void;
}): boolean {
  if (!isSpeechSupported()) return false;
  window.speechSynthesis.cancel();
  if (params.soundEnabled) {
    playRadioTelemetryChime();
  }

  const utterance = new SpeechSynthesisUtterance(params.text);
  utterance.lang = params.language === 'hi' ? 'hi-IN' : 'en-IN';
  utterance.rate = 0.98;
  utterance.pitch = 1.0;
  utterance.onend = () => params.onEnd?.();
  utterance.onerror = () => params.onEnd?.();
  window.speechSynthesis.speak(utterance);
  return true;
}
