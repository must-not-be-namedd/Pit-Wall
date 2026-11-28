import React, { useState } from 'react';
import { AlertCircle, ArrowRight, CheckCircle2 } from 'lucide-react';
import type { ClassLevel, PreferredLanguage } from '../../shared/types';
import { PitWallLogo, StartLightsIndicator } from '../components/MotorsportMotifs';
import { useAuth } from '../context/AuthContext';
import { useSound } from '../context/SoundContext';

const BOARDS = ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'Cambridge (IGCSE / A-Level)', 'Other'];
const STREAMS = ['Science (PCM)', 'Science (PCB)', 'Commerce', 'Humanities / Arts', 'General (Class 10)'];

export function ProfileSetupScreen({ onSaved }: { onSaved: () => void }) {
  const { firebaseUser, profile, saveProfile } = useAuth();
  const { setSoundEnabled: applyGlobalSound, playCue } = useSound();

  const [displayName, setDisplayName] = useState(
    profile?.displayName || firebaseUser?.displayName || firebaseUser?.email?.split('@')[0] || ''
  );
  const [classLevel, setClassLevel] = useState<ClassLevel>(profile?.classLevel || 'Class 12');
  const [board, setBoard] = useState(profile?.board || 'CBSE');
  const [stream, setStream] = useState(profile?.stream || 'Science (PCM)');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    profile?.preferredLanguage || 'en'
  );
  const [goal, setGoal] = useState(profile?.goal || '');
  // Enabled by default so F1 engine rev, cockpit button SFX, and pit-stop audio play out of the box
  const [soundEnabled, setSoundEnabled] = useState(profile?.soundEnabled ?? true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!displayName.trim()) {
      setError('Please enter your name.');
      return;
    }

    setSaving(true);
    try {
      await saveProfile({
        displayName: displayName.trim(),
        email: firebaseUser?.email || profile?.email || '',
        photoURL: firebaseUser?.photoURL || profile?.photoURL || null,
        classLevel,
        board,
        stream: classLevel === 'Class 10' ? 'General (Class 10)' : stream,
        institution: institution.trim() || null,
        goal: goal.trim() || null,
        preferredLanguage,
        soundEnabled,
        onboardingCompleted: true,
        accountStatus: 'active',
      });
      applyGlobalSound(soundEnabled, { playPreview: false });
      if (soundEnabled) {
        playCue('pit_release');
      }
      onSaved();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save student profile.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen pitwall-grid-bg text-[#E6EBF5] flex flex-col">
      <header className="w-full max-w-4xl mx-auto px-6 py-5 flex items-center justify-between">
        <PitWallLogo />
        <StartLightsIndicator litCount={4} label="DRIVER PROFILE" />
      </header>

      <main className="flex-1 flex items-center justify-center px-6 py-8">
        <form
          onSubmit={handleSubmit}
          className="max-w-xl w-full bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6"
        >
          <div>
            <h1 className="font-display text-2xl font-bold text-white">Set Up Your Profile</h1>
            <p className="text-sm text-[#94A3B8] mt-1">
              Personalise Pit Wall for your class, examination board, and debrief language.
            </p>
          </div>

          {error && (
            <div role="alert" className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="prof-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Student Name *
              </label>
              <input
                id="prof-name"
                type="text"
                required
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Aarav Sharma"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="prof-class" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Class *
              </label>
              <select
                id="prof-class"
                value={classLevel}
                onChange={(e) => setClassLevel(e.target.value as ClassLevel)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              >
                <option value="Class 10">Class 10</option>
                <option value="Class 12">Class 12</option>
              </select>
            </div>

            <div>
              <label htmlFor="prof-board" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Board *
              </label>
              <select
                id="prof-board"
                value={board}
                onChange={(e) => setBoard(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              >
                {BOARDS.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>

            {classLevel === 'Class 12' && (
              <div>
                <label htmlFor="prof-stream" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                  Stream
                </label>
                <select
                  id="prof-stream"
                  value={stream}
                  onChange={(e) => setStream(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
                >
                  {STREAMS.filter((s) => !s.includes('Class 10')).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={classLevel === 'Class 10' ? 'sm:col-span-2' : ''}>
              <label htmlFor="prof-inst" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                School / Institution (Optional)
              </label>
              <input
                id="prof-inst"
                type="text"
                maxLength={120}
                value={institution}
                onChange={(e) => setInstitution(e.target.value)}
                placeholder="Optional"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              />
            </div>

            <div>
              <span className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Preferred Debrief Language
              </span>
              <div className="grid grid-cols-2 gap-2 p-1 rounded-lg bg-[#081020] border border-[#1E3254]">
                <button
                  type="button"
                  onClick={() => setPreferredLanguage('en')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                    preferredLanguage === 'en' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  English
                </button>
                <button
                  type="button"
                  onClick={() => setPreferredLanguage('hi')}
                  className={`py-2 text-xs font-semibold rounded-md transition-colors ${
                    preferredLanguage === 'hi' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8]'
                  }`}
                >
                  Hindi
                </button>
              </div>
            </div>

            <div>
              <label htmlFor="prof-goal" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Target Goal (Optional)
              </label>
              <input
                id="prof-goal"
                type="text"
                maxLength={160}
                value={goal}
                onChange={(e) => setGoal(e.target.value)}
                placeholder="e.g. 92%+ in Boards"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              />
            </div>
          </div>

          <label className="flex items-start gap-3 p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] cursor-pointer">
            <input
              type="checkbox"
              checked={soundEnabled}
              onChange={(e) => setSoundEnabled(e.target.checked)}
              className="mt-0.5 rounded border-[#1E3254] bg-[#0E1A30] text-[#2D68BA]"
            />
            <div className="text-xs">
              <div className="font-medium text-[#E6EBF5]">Enable F1 race engine &amp; cockpit sound effects</div>
              <div className="text-[#94A3B8] mt-0.5">
                Plays startup rev, button clicks, Pit-Stop wheel guns, and mild background engine hum (mute anytime in the top bar).
              </div>
            </div>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {saving ? (
              'Saving Profile…'
            ) : (
              <>
                <CheckCircle2 className="w-4 h-4" />
                Save Profile & Enter Race Control
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </form>
      </main>
    </div>
  );
}
