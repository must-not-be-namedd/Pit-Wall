import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  bootstrapRaceEngineAudio,
  getLastExplicitCueTimestamp,
  getStoredSoundPreferences,
  isAudioUnlocked,
  persistSoundPreferences,
  startAmbientRaceEngine,
  stopAmbientRaceEngine,
  triggerPitWallSound,
  updateAmbientRaceEngineVolume,
  type SoundCueType,
} from '../lib/soundEngine';

interface SoundContextValue {
  soundEnabled: boolean;
  audioUnlocked: boolean;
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
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(() => isAudioUnlocked());

  // Persist user preference
  useEffect(() => {
    persistSoundPreferences(soundEnabled, volume);
  }, [soundEnabled, volume]);

  // On page load / reload (and whenever unmuted): play audible "DRH-BRH!" rev + start mild F1 engine hum
  useEffect(() => {
    if (!soundEnabled) {
      stopAmbientRaceEngine();
      return undefined;
    }

    return bootstrapRaceEngineAudio({
      enabled: true,
      volume,
      onUnlocked: () => setAudioUnlocked(true),
    });
  }, [soundEnabled]);

  // Smoothly update ambient engine volume as slider moves
  useEffect(() => {
    if (soundEnabled) {
      updateAmbientRaceEngineVolume(volume);
    }
  }, [volume, soundEnabled]);

  // Global delegated F1 button SFX: guarantees EVERY interactive button across the whole app
  // produces crisp, tactile cockpit audio unless it already triggered its own custom F1 cue or opted out.
  useEffect(() => {
    if (typeof document === 'undefined') return undefined;

    const handleGlobalClick = (event: MouseEvent) => {
      if (!soundEnabled || volume <= 0.01) return;
      const target = event.target as HTMLElement | null;
      if (!target) return;

      const interactive = target.closest(
        'button, [role="button"], [role="tab"], [role="radio"], a[href]'
      ) as HTMLElement | null;
      if (!interactive) return;
      if (
        interactive.hasAttribute('disabled') ||
        interactive.getAttribute('aria-disabled') === 'true' ||
        interactive.dataset.sfx === 'none'
      ) {
        return;
      }

      // Skip if this click already fired a dedicated F1 sound cue (e.g. DRH-BRH!, wheel_gun, box_box_call)
      const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
      if (now - getLastExplicitCueTimestamp() < 160) {
        return;
      }

      const customCue = interactive.dataset.sfx as SoundCueType | undefined;
      triggerPitWallSound(customCue || 'steering_click', {
        enabled: true,
        volume,
        fromGlobalClick: true,
      });
    };

    document.addEventListener('click', handleGlobalClick, false);
    return () => document.removeEventListener('click', handleGlobalClick, false);
  }, [soundEnabled, volume]);

  // Clean shutdown on unmount
  useEffect(() => {
    return () => stopAmbientRaceEngine();
  }, []);

  const setSoundEnabled = useCallback(
    (enabled: boolean, options?: { playPreview?: boolean }) => {
      const nextVol = enabled && volume <= 0.05 ? 0.85 : volume;
      if (nextVol !== volume) {
        setVolumeState(nextVol);
      }
      setSoundEnabledState(enabled);
      persistSoundPreferences(enabled, nextVol);
      if (enabled) {
        setAudioUnlocked(true);
        if (options?.playPreview !== false) {
          triggerPitWallSound('engine_drh_brh', {
            enabled: true,
            volume: nextVol,
            forcePreview: true,
          });
        }
        startAmbientRaceEngine(nextVol);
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
      if (!soundEnabled) return;
      setAudioUnlocked(true);
      triggerPitWallSound(cue, { enabled: true, volume });
    },
    [soundEnabled, volume]
  );

  const triggerEngineRev = useCallback(() => {
    const nextVol = volume <= 0.05 ? 0.85 : volume;
    if (nextVol !== volume) {
      setVolumeState(nextVol);
    }
    if (!soundEnabled) {
      setSoundEnabledState(true);
      persistSoundPreferences(true, nextVol);
    }
    setAudioUnlocked(true);
    triggerPitWallSound('engine_drh_brh', {
      enabled: true,
      volume: nextVol,
      forcePreview: true,
    });
    startAmbientRaceEngine(nextVol);
  }, [soundEnabled, volume]);

  const syncFromProfile = useCallback((profileSoundEnabled: boolean | undefined) => {
    if (typeof profileSoundEnabled === 'boolean') {
      const rawLocal =
        typeof window !== 'undefined' ? localStorage.getItem('pitwall_sound_enabled_v3') : null;
      // Only adopt profile preference if user has never set a local choice AND profile explicitly enabled it
      if (rawLocal === null && profileSoundEnabled) {
        setSoundEnabledState(true);
      }
    }
  }, []);

  return (
    <SoundContext.Provider
      value={{
        soundEnabled,
        audioUnlocked,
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
