import { setAmbientEngineSpeechDucking, triggerPitWallSound } from './soundEngine';

/**
 * Reliable, Chromium/Windows-safe Race Engineer Speech Synthesis playback.
 * Avoids the Chromium `pause()`-before-`cancel()` bug that silently wedges subsequent utterances.
 */

let activePlaybackToken = 0;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let activeOnEnd: (() => void) | null = null;
let pendingSpeakTimer: number | null = null;

export function playRadioTelemetryChime(volume?: number): void {
  triggerPitWallSound('radio_ptt', { enabled: true, volume, forcePreview: true });
}

export function isSpeechSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function isRadioSpeaking(): boolean {
  if (!isSpeechSupported()) return false;
  return Boolean(currentUtterance || window.speechSynthesis.speaking || window.speechSynthesis.pending);
}

function clearPendingTimer(): void {
  if (pendingSpeakTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(pendingSpeakTimer);
    pendingSpeakTimer = null;
  }
}

export function stopRadioDebrief(): void {
  activePlaybackToken += 1;
  clearPendingTimer();
  const finishCb = activeOnEnd;
  activeOnEnd = null;
  currentUtterance = null;
  setAmbientEngineSpeechDucking(false);

  if (isSpeechSupported()) {
    try {
      // Cancel cleanly WITHOUT calling pause() so Chromium never leaves the synth engine wedged
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speech state errors
    }
  }
  finishCb?.();
}

function splitIntoSpeechChunks(cleanText: string): string[] {
  const sentences = cleanText
    .split(/(?<=[.!?।])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean);

  const chunks: string[] = [];
  let buf = '';
  for (const s of sentences) {
    if ((buf + ' ' + s).trim().length <= 180) {
      buf = (buf + ' ' + s).trim();
    } else {
      if (buf) chunks.push(buf);
      if (s.length <= 180) {
        buf = s;
      } else {
        for (let i = 0; i < s.length; i += 170) {
          chunks.push(s.slice(i, i + 170).trim());
        }
        buf = '';
      }
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length > 0 ? chunks : [cleanText.slice(0, 180)];
}

function pickVoice(language: 'en' | 'hi'): SpeechSynthesisVoice | null {
  if (!isSpeechSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices || voices.length === 0) return null;
  if (language === 'hi') {
    return (
      voices.find((v) => v.lang.toLowerCase().startsWith('hi')) ||
      voices.find((v) => v.lang.toLowerCase().includes('en-in')) ||
      voices[0]
    );
  }
  return (
    voices.find((v) => /google|microsoft|natural/i.test(v.name) && v.lang.toLowerCase().startsWith('en')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-gb')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en-in')) ||
    voices.find((v) => v.lang.toLowerCase().startsWith('en')) ||
    voices[0]
  );
}

export function speakRadioDebrief(params: {
  text: string;
  language: 'en' | 'hi';
  soundEnabled: boolean;
  volume?: number;
  skipChime?: boolean;
  onEnd?: () => void;
}): boolean {
  if (!isSpeechSupported()) return false;

  // Cancel any prior speech cleanly first
  stopRadioDebrief();

  const cleanText = params.text
    .replace(/[#*_`>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleanText) return false;

  if (params.soundEnabled && !params.skipChime) {
    playRadioTelemetryChime(params.volume);
  }

  const token = ++activePlaybackToken;
  activeOnEnd = params.onEnd ?? null;
  setAmbientEngineSpeechDucking(true);
  const chunks = splitIntoSpeechChunks(cleanText);
  let idx = 0;

  const speakNext = () => {
    if (token !== activePlaybackToken) return;
    if (idx >= chunks.length) {
      const doneCb = activeOnEnd;
      activeOnEnd = null;
      currentUtterance = null;
      setAmbientEngineSpeechDucking(false);
      doneCb?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    idx += 1;
    utterance.lang = params.language === 'hi' ? 'hi-IN' : 'en-GB';
    const voice = pickVoice(params.language);
    if (voice) {
      utterance.voice = voice;
    }
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    utterance.volume = typeof params.volume === 'number' ? Math.max(0.25, Math.min(1, params.volume)) : 0.9;

    currentUtterance = utterance;

    utterance.onend = () => {
      if (token !== activePlaybackToken) return;
      speakNext();
    };
    utterance.onerror = () => {
      if (token !== activePlaybackToken) return;
      const doneCb = activeOnEnd;
      activeOnEnd = null;
      currentUtterance = null;
      setAmbientEngineSpeechDucking(false);
      doneCb?.();
    };

    try {
      // Ensure Chromium speech synthesis is unpaused before speaking
      if (window.speechSynthesis.paused) {
        window.speechSynthesis.resume();
      }
      window.speechSynthesis.speak(utterance);
    } catch {
      stopRadioDebrief();
    }
  };

  // Small 45ms delay lets Chromium flush cancel() before queueing the fresh utterance
  pendingSpeakTimer = window.setTimeout(() => {
    pendingSpeakTimer = null;
    if (token === activePlaybackToken) {
      speakNext();
    }
  }, 45);

  return true;
}
