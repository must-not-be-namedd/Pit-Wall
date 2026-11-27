import { triggerPitWallSound } from './soundEngine';

/**
 * Original, user-triggered race-engineer radio chime and reliable Speech Synthesis debrief.
 * Strictly user-triggered — NEVER autoplays.
 *
 * Uses sentence chunking + monotonic playback token so Stop Radio cancels immediately
 * and reliably on Chromium/Windows without getting stuck mid-utterance.
 */

let activePlaybackToken = 0;
let currentUtterance: SpeechSynthesisUtterance | null = null;
let activeOnEnd: (() => void) | null = null;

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

export function stopRadioDebrief(): void {
  activePlaybackToken += 1;
  const finishCb = activeOnEnd;
  activeOnEnd = null;
  currentUtterance = null;

  if (isSpeechSupported()) {
    try {
      // Calling pause() before cancel() avoids a Chromium/Windows bug where cancel() alone stalls
      window.speechSynthesis.pause();
      window.speechSynthesis.cancel();
    } catch {
      // Ignore browser speech state errors
    }
  }
  finishCb?.();
}

function splitIntoSpeechChunks(cleanText: string): string[] {
  const sentences = cleanText
    .split(/(?<=[.!?।])\s+/)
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
        // Hard wrap overly long clauses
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

export function speakRadioDebrief(params: {
  text: string;
  language: 'en' | 'hi';
  soundEnabled: boolean;
  volume?: number;
  onEnd?: () => void;
}): boolean {
  if (!isSpeechSupported()) return false;

  // Cancel any prior speech cleanly first
  stopRadioDebrief();

  const cleanText = params.text.replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleanText) return false;

  if (params.soundEnabled) {
    playRadioTelemetryChime(params.volume);
  }

  const token = ++activePlaybackToken;
  activeOnEnd = params.onEnd ?? null;
  const chunks = splitIntoSpeechChunks(cleanText);
  let idx = 0;

  const speakNext = () => {
    if (token !== activePlaybackToken) return;
    if (idx >= chunks.length) {
      const doneCb = activeOnEnd;
      activeOnEnd = null;
      currentUtterance = null;
      doneCb?.();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[idx]);
    idx += 1;
    utterance.lang = params.language === 'hi' ? 'hi-IN' : 'en-IN';
    utterance.rate = 0.98;
    utterance.pitch = 1.0;
    if (typeof params.volume === 'number') {
      utterance.volume = Math.max(0.1, Math.min(1, params.volume));
    }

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
      doneCb?.();
    };

    try {
      window.speechSynthesis.speak(utterance);
    } catch {
      stopRadioDebrief();
    }
  };

  speakNext();
  return true;
}
