import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  getStoredSoundPreferences,
  persistSoundPreferences,
  triggerPitWallSound,
  type SoundCueType,
} from '../lib/soundEngine';

interface SoundContextValue {
  soundEnabled: boolean;
  volume: number;
  setSoundEnabled: (enabled: boolean, options?: { playPreview?: boolean }) => void;
  setVolume: (volume: number) => void;
  playCue: (cue: SoundCueType) => void;
  syncFromProfile: (profileSoundEnabled: boolean | undefined) => void;
}

const SoundContext = createContext<SoundContextValue | null>(null);

export function SoundProvider({ children }: { children: React.ReactNode }) {
  const initial = getStoredSoundPreferences();
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(initial.enabled);
  const [volume, setVolumeState] = useState<number>(initial.volume);

  useEffect(() => {
    persistSoundPreferences(soundEnabled, volume);
  }, [soundEnabled, volume]);

  const setSoundEnabled = useCallback(
    (enabled: boolean, options?: { playPreview?: boolean }) => {
      setSoundEnabledState(enabled);
      persistSoundPreferences(enabled, volume);
      if (enabled && options?.playPreview !== false) {
        triggerPitWallSound('engine_start', { enabled: true, volume, forcePreview: true });
      }
    },
    [volume]
  );

  const setVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setVolumeState(clamped);
      persistSoundPreferences(soundEnabled, clamped);
    },
    [soundEnabled]
  );

  const playCue = useCallback(
    (cue: SoundCueType) => {
      triggerPitWallSound(cue, { enabled: soundEnabled, volume });
    },
    [soundEnabled, volume]
  );

  const syncFromProfile = useCallback((profileSoundEnabled: boolean | undefined) => {
    if (typeof profileSoundEnabled === 'boolean') {
      // Only adopt true if user hasn't explicitly muted locally in this browser session
      const rawLocal = typeof window !== 'undefined' ? localStorage.getItem('pitwall_sound_enabled') : null;
      if (rawLocal === null) {
        setSoundEnabledState(profileSoundEnabled);
      }
    }
  }, []);

  return (
    <SoundContext.Provider
      value={{
        soundEnabled,
        volume,
        setSoundEnabled,
        setVolume,
        playCue,
        syncFromProfile,
      }}
    >
      {children}
    </SoundContext.Provider>
  );
}

export function useSound(): SoundContextValue {
  const ctx = useContext(SoundContext);
  if (!ctx) {
    throw new Error('useSound must be used within a SoundProvider');
  }
  return ctx;
}
