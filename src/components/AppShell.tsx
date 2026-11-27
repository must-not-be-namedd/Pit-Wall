import React from 'react';
import { motion, useReducedMotion } from 'motion/react';
import {
  FilePlus2,
  History,
  Home,
  Radio,
  Settings,
  TrendingUp,
} from 'lucide-react';
import type { UserProfile } from '../../shared/types';
import { useSound } from '../context/SoundContext';
import { PitWallLogo, SoundControlPopover } from './MotorsportMotifs';

export type AppRoute =
  | 'welcome'
  | 'onboarding'
  | 'auth'
  | 'profile_setup'
  | 'dashboard'
  | 'exam_setup'
  | 'exam_upload'
  | 'live_analysis'
  | 'debrief_overview'
  | 'debrief_mistakes'
  | 'debrief_strategy'
  | 'debrief_radio'
  | 'engineers_radio'
  | 'history'
  | 'progress'
  | 'settings';

interface AppShellProps {
  activeRoute: AppRoute;
  onNavigate: (route: AppRoute) => void;
  profile: UserProfile | null;
  userEmail: string | null;
  pageTitle: string;
  pageSubtitle?: string;
  headerAction?: React.ReactNode;
  children: React.ReactNode;
}

const NAV_ITEMS: Array<{
  id: AppRoute;
  label: string;
  shortLabel: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'dashboard', label: 'Race Control', shortLabel: 'Home', icon: Home },
  { id: 'exam_setup', label: 'New Exam', shortLabel: 'New Lap', icon: FilePlus2 },
  { id: 'history', label: 'Race History', shortLabel: 'History', icon: History },
  { id: 'progress', label: 'Your Progress', shortLabel: 'Progress', icon: TrendingUp },
  { id: 'engineers_radio', label: 'Engineer’s Radio', shortLabel: 'Radio', icon: Radio },
  { id: 'settings', label: 'Profile & Settings', shortLabel: 'Settings', icon: Settings },
];

function isNavActive(navId: AppRoute, activeRoute: AppRoute): boolean {
  if (navId === activeRoute) return true;
  if (navId === 'exam_setup' && (activeRoute === 'exam_upload' || activeRoute === 'live_analysis')) {
    return true;
  }
  if (
    navId === 'history' &&
    (activeRoute === 'debrief_overview' ||
      activeRoute === 'debrief_mistakes' ||
      activeRoute === 'debrief_strategy' ||
      activeRoute === 'debrief_radio')
  ) {
    return true;
  }
  return false;
}

export function AppShell({
  activeRoute,
  onNavigate,
  profile,
  userEmail,
  pageTitle,
  pageSubtitle,
  headerAction,
  children,
}: AppShellProps) {
  const shouldReduceMotion = useReducedMotion();
  const { playCue } = useSound();
  const displayName = profile?.displayName || userEmail?.split('@')[0] || 'Student';
  const initials = displayName
    .split(' ')
    .filter(Boolean)
    .slice(0, 2)
    .map((s) => s[0]?.toUpperCase() || '')
    .join('');

  const handleNavClick = (target: AppRoute) => {
    if (target !== activeRoute) {
      playCue('transition');
      onNavigate(target);
    }
  };

  return (
    <div className="min-h-screen bg-[#081020] text-[#E6EBF5] flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside
        aria-label="Primary navigation"
        className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0A1326] border-r border-[#1E3254] z-30"
      >
        <div className="h-16 px-5 flex items-center border-b border-[#1E3254]">
          <button
            type="button"
            onClick={() => handleNavClick('dashboard')}
            className="text-left focus-visible:outline-2"
            aria-label="Go to Pit Wall Race Control"
          >
            <PitWallLogo />
          </button>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1.5">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isNavActive(item.id, activeRoute);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNavClick(item.id)}
                aria-current={active ? 'page' : undefined}
                className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-[#102A56] text-white border border-[#2D68BA]/60'
                    : 'text-[#94A3B8] hover:text-[#E6EBF5] hover:bg-[#0E1A30] border border-transparent'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active ? 'text-[#F9C846]' : item.id === 'engineers_radio' ? 'text-[#22D3EE]' : 'text-[#64748B]'
                    }`}
                  />
                  <span>{item.label}</span>
                </span>
                {item.id === 'engineers_radio' && (
                  <span className="px-1.5 py-0.5 rounded bg-[#00A9A5]/15 text-[10px] font-mono-tabular text-[#22D3EE]">
                    AI
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-[#1E3254]">
          <button
            type="button"
            onClick={() => handleNavClick('settings')}
            className="w-full flex items-center gap-3 p-2.5 rounded-lg bg-[#0E1A30] hover:bg-[#12213C] border border-[#1E3254] transition-colors text-left"
          >
            <div className="w-9 h-9 rounded-full bg-[#102A56] border border-[#2D68BA] flex items-center justify-center font-display text-xs font-bold text-[#E6EBF5] shrink-0">
              {initials || 'ST'}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-sm font-medium text-[#E6EBF5] truncate">{displayName}</div>
              <div className="text-xs text-[#94A3B8] truncate">
                {profile ? `${profile.classLevel} · ${profile.board}` : 'Complete profile'}
              </div>
            </div>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-0">
        {/* Top Bar */}
        <header className="sticky top-0 z-20 h-16 bg-[#081020]/95 backdrop-blur border-b border-[#1E3254] px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => handleNavClick('dashboard')}
              className="lg:hidden shrink-0"
              aria-label="Go to Race Control"
            >
              <PitWallLogo compact />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-base sm:text-lg font-bold tracking-wide text-[#E6EBF5] truncate">
                {pageTitle}
              </h1>
              {pageSubtitle && (
                <p className="hidden sm:block text-xs text-[#94A3B8] truncate">{pageSubtitle}</p>
              )}
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <SoundControlPopover />
            {headerAction}
          </div>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
          <motion.div
            key={activeRoute}
            initial={shouldReduceMotion ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: shouldReduceMotion ? 0 : 0.18, ease: 'easeOut' }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile Bottom Navigation (>= 44px touch targets) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 h-16 bg-[#0A1326]/95 backdrop-blur border-t border-[#1E3254] z-30 grid grid-cols-6"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = isNavActive(item.id, activeRoute);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavClick(item.id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-1 min-h-[44px] text-[10px] font-medium transition-colors ${
                active ? 'text-[#F9C846]' : 'text-[#94A3B8]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span className="truncate max-w-[58px]">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
