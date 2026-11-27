import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  bootstrapRaceEngineAudio,
  getStoredSoundPreferences,
  persistSoundPreferences,
  startAmbientRaceEngine,
  stopAmbientRaceEngine,
  triggerPitWallSound,
  updateAmbientRaceEngineVolume,
  type SoundCueType,
} from '../lib/soundEngine';

interface SoundContextValue {
  soundEnabled: boolean;
  volume: number;
  setSoundEnabled: (enabled: boolean, options?: { playPreview?: boolean }) => void;
  setVolume: (volume: number) => void;
  playCue: (cue: SoundCueType) => void;
  triggerEngineRev: () => void;
  syncFromProfile: (profileSoundEnabled: boolean | undefined) => void;
}

const SoundContext = createContext<SoundContextValue | null>(null);

export function SoundProvider({ children }: { children: React.ReactNode }) {
  const initial = getStoredSoundPreferences();
  const [soundEnabled, setSoundEnabledState] = useState<boolean>(initial.enabled);
  const [volume, setVolumeState] = useState<number>(initial.volume);
  const bootedRef = useRef(false);

  // Persist user preference
  useEffect(() => {
    persistSoundPreferences(soundEnabled, volume);
  }, [soundEnabled, volume]);

  // On initial page load/reload: fire audible "DRH-BRH!" rev + start mild background race car hum
  useEffect(() => {
    if (!bootedRef.current) {
      bootedRef.current = true;
      if (soundEnabled) {
        return bootstrapRaceEngineAudio({ enabled: true, volume });
      }
      return undefined;
    }

    if (soundEnabled) {
      startAmbientRaceEngine(volume);
    } else {
      stopAmbientRaceEngine();
    }
    return undefined;
  }, [soundEnabled]);

  // Smoothly update ambient engine volume as slider moves
  useEffect(() => {
    if (soundEnabled) {
      updateAmbientRaceEngineVolume(volume);
    }
  }, [volume, soundEnabled]);

  // Clean shutdown on unmount
  useEffect(() => {
    return () => stopAmbientRaceEngine();
  }, []);

  const setSoundEnabled = useCallback(
    (enabled: boolean, options?: { playPreview?: boolean }) => {
      setSoundEnabledState(enabled);
      persistSoundPreferences(enabled, volume);
      if (enabled) {
        if (options?.playPreview !== false) {
          triggerPitWallSound('engine_drh_brh', { enabled: true, volume, forcePreview: true });
        }
        startAmbientRaceEngine(volume);
      } else {
        stopAmbientRaceEngine();
      }
    },
    [volume]
  );

  const setVolume = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setVolumeState(clamped);
      persistSoundPreferences(soundEnabled, clamped);
      if (soundEnabled) {
        updateAmbientRaceEngineVolume(clamped);
      }
    },
    [soundEnabled]
  );

  const playCue = useCallback(
    (cue: SoundCueType) => {
      triggerPitWallSound(cue, { enabled: soundEnabled, volume });
    },
    [soundEnabled, volume]
  );

  const triggerEngineRev = useCallback(() => {
    if (!soundEnabled) {
      setSoundEnabledState(true);
      persistSoundPreferences(true, volume);
    }
    triggerPitWallSound('engine_drh_brh', { enabled: true, volume, forcePreview: true });
    startAmbientRaceEngine(volume);
  }, [soundEnabled, volume]);

  const syncFromProfile = useCallback((profileSoundEnabled: boolean | undefined) => {
    if (typeof profileSoundEnabled === 'boolean') {
      const rawLocal = typeof window !== 'undefined' ? localStorage.getItem('pitwall_sound_enabled_v2') : null;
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
        triggerEngineRev,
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
