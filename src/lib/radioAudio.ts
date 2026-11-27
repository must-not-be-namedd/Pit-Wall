import { triggerPitWallSound } from './soundEngine';

/**
 * Original, user-triggered race-engineer radio chime and optional Speech Synthesis debrief.
 * Strictly user-triggered — NEVER autoplays.
 */
export function playRadioTelemetryChime(volume?: number): void {
  triggerPitWallSound('radio_ptt', { enabled: true, volume, forcePreview: true });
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
  volume?: number;
  onEnd?: () => void;
}): boolean {
  if (!isSpeechSupported()) return false;
  window.speechSynthesis.cancel();
  if (params.soundEnabled) {
    playRadioTelemetryChime(params.volume);
  }

  const cleanText = params.text.replace(/[#*_`>]/g, ' ').replace(/\s+/g, ' ').trim();
  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = params.language === 'hi' ? 'hi-IN' : 'en-IN';
  utterance.rate = 0.98;
  utterance.pitch = 1.0;
  if (typeof params.volume === 'number') {
    utterance.volume = Math.max(0.1, Math.min(1, params.volume));
  }
  utterance.onend = () => params.onEnd?.();
  utterance.onerror = () => params.onEnd?.();
  window.speechSynthesis.speak(utterance);
  return true;
}
