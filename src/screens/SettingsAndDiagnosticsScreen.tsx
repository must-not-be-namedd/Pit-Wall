import React, { useState } from 'react';
import {
  AlertCircle,
  LogOut,
  Shield,
  Trash2,
  Volume2,
} from 'lucide-react';
import type {
  ClassLevel,
  PreferredLanguage,
  SavedExamAttempt,
} from '../../shared/types';
import { useAuth } from '../context/AuthContext';
import { useSound } from '../context/SoundContext';
import { FIRESTORE_DATABASE_ID } from '../lib/firebase';
import { deleteAllUserData } from '../lib/firestoreRepo';

const BOARDS = ['CBSE', 'ICSE / ISC', 'State Board', 'IB', 'Cambridge (IGCSE / A-Level)', 'Other'];
const STREAMS = ['Science (PCM)', 'Science (PCB)', 'Commerce', 'Humanities / Arts', 'General (Class 10)'];

export function SettingsAndDiagnosticsScreen({
  attempts,
  onDataCleared,
}: {
  attempts: SavedExamAttempt[];
  onDataCleared: () => void;
}) {
  const { firebaseUser, profile, saveProfile, logout } = useAuth();
  const {
    soundEnabled: globalSoundEnabled,
    volume: globalVolume,
    setSoundEnabled: setGlobalSoundEnabled,
    setVolume: setGlobalVolume,
  } = useSound();

  const [displayName, setDisplayName] = useState(profile?.displayName || firebaseUser?.displayName || '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(profile?.classLevel || 'Class 12');
  const [board, setBoard] = useState(profile?.board || 'CBSE');
  const [stream, setStream] = useState(profile?.stream || 'Science (PCM)');
  const [institution, setInstitution] = useState(profile?.institution || '');
  const [goal, setGoal] = useState(profile?.goal || '');
  const [preferredLanguage, setPreferredLanguage] = useState<PreferredLanguage>(
    profile?.preferredLanguage || 'en'
  );
  const [soundEnabled, setSoundEnabled] = useState(globalSoundEnabled);
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileFeedback, setProfileFeedback] = useState<string | null>(null);

  const [confirmPurge, setConfirmPurge] = useState(false);
  const [purging, setPurging] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileFeedback(null);
    setSavingProfile(true);
    try {
      await saveProfile({
        displayName: displayName.trim() || 'Student',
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
      setGlobalSoundEnabled(soundEnabled, { playPreview: soundEnabled });
      setProfileFeedback('Profile and preferences saved.');
    } catch (err) {
      setProfileFeedback(err instanceof Error ? err.message : 'Failed to save profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  return (
    <div className="space-y-8">
      {/* Profile & Preferences Form */}
      <form
        onSubmit={handleSaveProfile}
        className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6"
      >
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#1E3254] pb-4">
          <div>
            <h2 className="font-display text-lg font-bold text-white">Student Profile &amp; Preferences</h2>
            <p className="text-xs text-[#94A3B8] mt-0.5">
              Signed in as {firebaseUser?.email || 'Not signed in'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void logout()}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-semibold text-[#F9C846]"
          >
            <LogOut className="w-4 h-4" />
            Sign Out
          </button>
        </div>

        {profileFeedback && (
          <div className="p-3 rounded-lg bg-[#00A9A5]/15 border border-[#00A9A5]/40 text-xs text-[#E6EBF5]">
            {profileFeedback}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Name
            </label>
            <input
              id="set-name"
              type="text"
              required
              maxLength={100}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-class" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Class
            </label>
            <select
              id="set-class"
              value={classLevel}
              onChange={(e) => setClassLevel(e.target.value as ClassLevel)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            >
              <option value="Class 10">Class 10</option>
              <option value="Class 12">Class 12</option>
            </select>
          </div>

          <div>
            <label htmlFor="set-board" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Board
            </label>
            <select
              id="set-board"
              value={board}
              onChange={(e) => setBoard(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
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
              <label htmlFor="set-stream" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Stream
              </label>
              <select
                id="set-stream"
                value={stream}
                onChange={(e) => setStream(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
              >
                {STREAMS.filter((s) => !s.includes('Class 10')).map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="set-inst" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Institution (Optional)
            </label>
            <input
              id="set-inst"
              type="text"
              maxLength={120}
              value={institution}
              onChange={(e) => setInstitution(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-goal" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Academic Goal (Optional)
            </label>
            <input
              id="set-goal"
              type="text"
              maxLength={160}
              value={goal}
              onChange={(e) => setGoal(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            />
          </div>

          <div>
            <label htmlFor="set-lang" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Preferred Debrief Language
            </label>
            <select
              id="set-lang"
              value={preferredLanguage}
              onChange={(e) => setPreferredLanguage(e.target.value as PreferredLanguage)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white"
            >
              <option value="en">English</option>
              <option value="hi">Hindi</option>
            </select>
          </div>

          <div className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] space-y-2.5">
            <label className="flex items-center justify-between gap-3 text-xs text-[#E6EBF5] cursor-pointer">
              <span className="flex items-center gap-2 font-medium">
                <Volume2 className="w-4 h-4 text-[#22D3EE]" />
                Race Engine Ambient &amp; Sound FX
              </span>
              <input
                type="checkbox"
                checked={globalSoundEnabled}
                onChange={(e) => {
                  const next = e.target.checked;
                  setSoundEnabled(next);
                  setGlobalSoundEnabled(next, { playPreview: next });
                }}
              />
            </label>
            <div className="flex items-center gap-3 text-[11px] text-[#94A3B8]">
              <span>Volume</span>
              <input
                type="range"
                min={0}
                max={100}
                aria-label="Sound effects volume"
                value={Math.round(globalVolume * 100)}
                onChange={(e) => setGlobalVolume(Number(e.target.value) / 100)}
                className="flex-1 accent-[#3B82F6]"
              />
              <span className="font-mono-tabular w-9 text-right">{Math.round(globalVolume * 100)}%</span>
            </div>
          </div>
        </div>

        <div className="flex justify-end">
          <button
            type="submit"
            disabled={savingProfile}
            className="px-5 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold disabled:opacity-50"
          >
            {savingProfile ? 'Saving…' : 'Save Changes'}
          </button>
        </div>
      </form>

      {/* Privacy & Data Control */}
      <section className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2.5">
          <Shield className="w-5 h-5 text-[#22D3EE]" />
          <h3 className="font-display text-base font-semibold text-white">
            Privacy, Data Handling &amp; Account Deletion
          </h3>
        </div>
        <div className="text-xs text-[#94A3B8] space-y-2 leading-relaxed">
          <p>
            <strong className="text-[#E6EBF5]">Private Evaluation:</strong> Uploaded answer sheets are analysed securely on the server and temporary uploads are cleaned up immediately after extraction.
          </p>
          <p>
            <strong className="text-[#E6EBF5]">Isolated Student Archive:</strong> Your saved reports ({attempts.length} attempt{attempts.length === 1 ? '' : 's'}), profile, and study logs are stored privately under your account ({FIRESTORE_DATABASE_ID}).
          </p>
        </div>

        <div className="pt-3 border-t border-[#1E3254]">
          {!confirmPurge ? (
            <button
              type="button"
              onClick={() => setConfirmPurge(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-xs font-semibold text-red-200"
            >
              <Trash2 className="w-4 h-4" />
              Delete All My Pit Wall Data
            </button>
          ) : (
            <div className="p-4 rounded-lg bg-red-500/15 border border-red-500/40 space-y-3">
              <div className="flex items-start gap-2 text-xs text-red-200">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>
                  This permanently deletes all saved exam attempts, mistakes, Pit-Stop strategies, daily activity, and your profile record. This cannot be undone.
                </span>
              </div>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  disabled={purging}
                  onClick={async () => {
                    if (!firebaseUser) return;
                    setPurging(true);
                    try {
                      await deleteAllUserData(firebaseUser.uid);
                      setConfirmPurge(false);
                      onDataCleared();
                    } finally {
                      setPurging(false);
                    }
                  }}
                  className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                >
                  {purging ? 'Deleting All Records…' : 'Permanently Delete Everything'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmPurge(false)}
                  className="px-3 py-2 rounded-lg bg-[#081020] text-xs text-[#94A3B8]"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
