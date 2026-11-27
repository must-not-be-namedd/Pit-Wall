/**
 * Generates punchy Formula 1 × Academic Subject telemetry callouts
 * anchored around the 3D Pit Wall telemetry car on the Progress screen.
 *
 * - For returning students: synthesizes insights directly from real saved exams,
 *   subjects, scores, and recurring mistake topics/categories.
 * - For new students (0 exams): tailors catchy F1 × Subject phrases to their
 *   stream (PCM / PCB / Commerce / Humanities / General) so the 3D bay feels
 *   immediately purposeful and motivating.
 */

import { ensureAttemptSummary, MISTAKE_CATEGORY_LABELS } from '../../shared/reconciliation';
import type {
  ExamMistakeRecord,
  SavedExamAttempt,
  UserProfile,
} from '../../shared/types';

export type CarTelemetryZone = 'front_wing' | 'cockpit' | 'sidepod' | 'rear_wing';

export interface TelemetryCarCallout {
  id: string;
  zone: CarTelemetryZone;
  zoneLabel: string;
  sectorTag: string;
  phrase: string;
  metricBadge: string;
  accent: 'yellow' | 'cyan' | 'blue' | 'silver';
  cameraAzimuth: number;
  source: 'history' | 'starter';
}

function shortenTopic(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length <= 24) return cleaned;
  return `${cleaned.slice(0, 22).trim()}…`;
}

function getStarterCallouts(profile: UserProfile | null): TelemetryCarCallout[] {
  const stream = (profile?.stream || '').toLowerCase();

  if (stream.includes('pcm') || stream.includes('math') || stream.includes('science')) {
    return [
      {
        id: 'starter-fw',
        zone: 'front_wing',
        zoneLabel: 'FRONT WING · AERO',
        sectorTag: 'TRIGONOMETRY',
        phrase: 'Dig deeper on that Trigonometry lap — hit every identity apex.',
        metricBadge: 'SECTOR 1',
        accent: 'yellow',
        cameraAzimuth: 0.45,
        source: 'starter',
      },
      {
        id: 'starter-cp',
        zone: 'cockpit',
        zoneLabel: 'COCKPIT · STRATEGY',
        sectorTag: 'CALCULUS',
        phrase: 'DRS wide open through Integration — zero step drift.',
        metricBadge: 'RACE PACE',
        accent: 'cyan',
        cameraAzimuth: 1.15,
        source: 'starter',
      },
      {
        id: 'starter-sp',
        zone: 'sidepod',
        zoneLabel: 'SIDEPOD · COOLING',
        sectorTag: 'PHYSICS',
        phrase: 'Late-brake on Kinematics signs & SI units before qualifying.',
        metricBadge: 'GRIP CHECK',
        accent: 'blue',
        cameraAzimuth: -1.15,
        source: 'starter',
      },
      {
        id: 'starter-rw',
        zone: 'rear_wing',
        zoneLabel: 'REAR WING · DRS',
        sectorTag: 'CHEMISTRY',
        phrase: 'Box for Organic Mechanisms — fresh tyres for full marks.',
        metricBadge: 'PIT CALL',
        accent: 'silver',
        cameraAzimuth: 2.55,
        source: 'starter',
      },
    ];
  }

  if (stream.includes('pcb') || stream.includes('bio')) {
    return [
      {
        id: 'starter-fw',
        zone: 'front_wing',
        zoneLabel: 'FRONT WING · AERO',
        sectorTag: 'BIOLOGY',
        phrase: 'Purple sector on Genetics diagrams — label every apex clean.',
        metricBadge: 'SECTOR 1',
        accent: 'cyan',
        cameraAzimuth: 0.45,
        source: 'starter',
      },
      {
        id: 'starter-cp',
        zone: 'cockpit',
        zoneLabel: 'COCKPIT · STRATEGY',
        sectorTag: 'CHEMISTRY',
        phrase: 'Box for Organic Reaction checks — lock in reagent grip.',
        metricBadge: 'PIT CALL',
        accent: 'yellow',
        cameraAzimuth: 1.15,
        source: 'starter',
      },
      {
        id: 'starter-sp',
        zone: 'sidepod',
        zoneLabel: 'SIDEPOD · PACE',
        sectorTag: 'PHYSICS',
        phrase: 'Dig deeper on Optics ray-tracing — clean lines win tenths.',
        metricBadge: 'AERO LOCK',
        accent: 'blue',
        cameraAzimuth: -1.15,
        source: 'starter',
      },
      {
        id: 'starter-rw',
        zone: 'rear_wing',
        zoneLabel: 'REAR WING · DRS',
        sectorTag: 'PHYSIOLOGY',
        phrase: 'DRS open on Human Physiology — push flat-out to the flag.',
        metricBadge: 'FULL SEND',
        accent: 'silver',
        cameraAzimuth: 2.55,
        source: 'starter',
      },
    ];
  }

  if (stream.includes('commerce') || stream.includes('account') || stream.includes('econ')) {
    return [
      {
        id: 'starter-fw',
        zone: 'front_wing',
        zoneLabel: 'FRONT WING · AERO',
        sectorTag: 'ACCOUNTANCY',
        phrase: 'Balance Sheet DRS — zero ledger drift into Turn 1.',
        metricBadge: 'SECTOR 1',
        accent: 'cyan',
        cameraAzimuth: 0.45,
        source: 'starter',
      },
      {
        id: 'starter-cp',
        zone: 'cockpit',
        zoneLabel: 'COCKPIT · STRATEGY',
        sectorTag: 'ECONOMICS',
        phrase: 'Apex those Elasticity curves clean — nail every graph label.',
        metricBadge: 'RACE PACE',
        accent: 'yellow',
        cameraAzimuth: 1.15,
        source: 'starter',
      },
      {
        id: 'starter-sp',
        zone: 'sidepod',
        zoneLabel: 'SIDEPOD · PACE',
        sectorTag: 'BUSINESS',
        phrase: 'Dig deeper on Case-Study keywords — pit for sharp bullet points.',
        metricBadge: 'GRIP CHECK',
        accent: 'blue',
        cameraAzimuth: -1.15,
        source: 'starter',
      },
      {
        id: 'starter-rw',
        zone: 'rear_wing',
        zoneLabel: 'REAR WING · DRS',
        sectorTag: 'MATHS',
        phrase: 'Push flat-out on Probability & Stats — purple sector finish.',
        metricBadge: 'QUALIFYING',
        accent: 'silver',
        cameraAzimuth: 2.55,
        source: 'starter',
      },
    ];
  }

  return [
    {
      id: 'starter-fw',
      zone: 'front_wing',
      zoneLabel: 'FRONT WING · AERO',
      sectorTag: 'TRIGONOMETRY',
      phrase: 'Dig deeper on that Trigonometry lap — hit every identity apex.',
      metricBadge: 'SECTOR 1',
      accent: 'yellow',
      cameraAzimuth: 0.45,
      source: 'starter',
    },
    {
      id: 'starter-cp',
      zone: 'cockpit',
      zoneLabel: 'COCKPIT · STRATEGY',
      sectorTag: 'CORE CONCEPTS',
      phrase: 'DRS wide open on structured answers — zero marks left on track.',
      metricBadge: 'RACE PACE',
      accent: 'cyan',
      cameraAzimuth: 1.15,
      source: 'starter',
    },
    {
      id: 'starter-sp',
      zone: 'sidepod',
      zoneLabel: 'SIDEPOD · COOLING',
      sectorTag: 'ACCURACY',
      phrase: 'Late-brake on calculation checks — save 3+ marks per lap.',
      metricBadge: 'GRIP CHECK',
      accent: 'blue',
      cameraAzimuth: -1.15,
      source: 'starter',
    },
    {
      id: 'starter-rw',
      zone: 'rear_wing',
      zoneLabel: 'REAR WING · DRS',
      sectorTag: 'EXAM PACE',
      phrase: 'Upload your first sheet to unlock live Pit-Wall sector telemetry.',
      metricBadge: 'GRID READY',
      accent: 'silver',
      cameraAzimuth: 2.55,
      source: 'starter',
    },
  ];
}

export function buildF1SubjectCallouts(params: {
  profile: UserProfile | null;
  attempts: SavedExamAttempt[];
  mistakesByAttempt: Record<string, ExamMistakeRecord[]>;
}): TelemetryCarCallout[] {
  const { profile, attempts, mistakesByAttempt } = params;
  if (attempts.length === 0) {
    return getStarterCallouts(profile);
  }

  const allMistakes = Object.values(mistakesByAttempt).flat();

  // Rank topics by frequency + marks lost
  const topicStats = new Map<string, { count: number; marksLost: number; subject: string }>();
  for (const att of attempts) {
    const ms = mistakesByAttempt[att.attemptId] ?? [];
    for (const m of ms) {
      const topic = (m.topic || att.subject || 'General').trim();
      const prev = topicStats.get(topic) ?? { count: 0, marksLost: 0, subject: att.subject };
      prev.count += 1;
      prev.marksLost += m.marksLost ?? 0;
      topicStats.set(topic, prev);
    }
  }
  const rankedTopics = Array.from(topicStats.entries()).sort(
    (a, b) => b[1].marksLost - a[1].marksLost || b[1].count - a[1].count
  );

  // Rank categories
  const catCounts = new Map<string, number>();
  for (const m of allMistakes) {
    catCounts.set(m.category, (catCounts.get(m.category) ?? 0) + 1);
  }
  const topCat = Array.from(catCounts.entries()).sort((a, b) => b[1] - a[1])[0];

  // Best & weakest subject by average %
  const subjectAgg = new Map<string, { sum: number; count: number }>();
  for (const att of attempts) {
    const pct = ensureAttemptSummary(att).percentage;
    if (pct !== null) {
      const prev = subjectAgg.get(att.subject) ?? { sum: 0, count: 0 };
      prev.sum += pct;
      prev.count += 1;
      subjectAgg.set(att.subject, prev);
    }
  }
  const subjectAverages = Array.from(subjectAgg.entries())
    .map(([sub, d]) => ({ subject: sub, avg: Math.round((d.sum / d.count) * 10) / 10 }))
    .sort((a, b) => b.avg - a.avg);

  const latest = attempts[0];
  const latestSummary = ensureAttemptSummary(latest);
  const topTopic = rankedTopics[0];
  const secondTopic = rankedTopics[1];
  const bestSubject = subjectAverages[0];
  const focusSubject = subjectAverages[subjectAverages.length - 1];

  const callouts: TelemetryCarCallout[] = [];

  // 1. FRONT WING — Top target topic to dig deeper on
  if (topTopic) {
    const [topicName, stat] = topTopic;
    const lostTag = stat.marksLost > 0 ? `−${stat.marksLost}M ON TRACK` : `${stat.count} FLAG${stat.count > 1 ? 'S' : ''}`;
    callouts.push({
      id: 'hist-fw',
      zone: 'front_wing',
      zoneLabel: 'FRONT WING · AERO',
      sectorTag: shortenTopic(topicName).toUpperCase(),
      phrase: `Dig deeper on ${shortenTopic(topicName)} lap — reclaim lost tenths.`,
      metricBadge: lostTag,
      accent: 'yellow',
      cameraAzimuth: 0.45,
      source: 'history',
    });
  } else {
    callouts.push({
      id: 'hist-fw',
      zone: 'front_wing',
      zoneLabel: 'FRONT WING · AERO',
      sectorTag: latest.subject.toUpperCase(),
      phrase: `Dig deeper on ${latest.subject} Sector 1 — clean entry, sharp exit.`,
      metricBadge: latestSummary.percentage !== null ? `${latestSummary.percentage}% LAP` : 'ACTIVE LAP',
      accent: 'yellow',
      cameraAzimuth: 0.45,
      source: 'history',
    });
  }

  // 2. COCKPIT — Mistake pattern or Pit-Stop strategy call
  if (topCat) {
    const label = MISTAKE_CATEGORY_LABELS[topCat[0] as keyof typeof MISTAKE_CATEGORY_LABELS] || topCat[0];
    callouts.push({
      id: 'hist-cp',
      zone: 'cockpit',
      zoneLabel: 'COCKPIT · RADIO',
      sectorTag: 'PIT CALL',
      phrase: `Box for ${shortenTopic(label)} — lock down clean execution.`,
      metricBadge: `${topCat[1]}× FLAGGED`,
      accent: 'cyan',
      cameraAzimuth: 1.15,
      source: 'history',
    });
  } else if (latestSummary.marksLost !== null && latestSummary.marksLost > 0) {
    callouts.push({
      id: 'hist-cp',
      zone: 'cockpit',
      zoneLabel: 'COCKPIT · RADIO',
      sectorTag: latest.subject.toUpperCase(),
      phrase: `Box, box on ${latest.subject} — ${latestSummary.marksLost} marks ripe for recovery.`,
      metricBadge: `+${latestSummary.marksLost}M TARGET`,
      accent: 'cyan',
      cameraAzimuth: 1.15,
      source: 'history',
    });
  } else {
    callouts.push({
      id: 'hist-cp',
      zone: 'cockpit',
      zoneLabel: 'COCKPIT · RADIO',
      sectorTag: latest.subject.toUpperCase(),
      phrase: `Telemetry locked on ${latest.subject} — stay on the racing line.`,
      metricBadge: `${attempts.length} LAP${attempts.length > 1 ? 'S' : ''}`,
      accent: 'cyan',
      cameraAzimuth: 1.15,
      source: 'history',
    });
  }

  // 3. SIDEPOD — Secondary topic OR subject pace
  if (secondTopic) {
    const [topicName, stat] = secondTopic;
    callouts.push({
      id: 'hist-sp',
      zone: 'sidepod',
      zoneLabel: 'SIDEPOD · GRIP',
      sectorTag: shortenTopic(topicName).toUpperCase(),
      phrase: `Late-brake on ${shortenTopic(topicName)} — tighten Sector 2 pace.`,
      metricBadge: stat.marksLost > 0 ? `−${stat.marksLost}M` : `${stat.count}×`,
      accent: 'blue',
      cameraAzimuth: -1.15,
      source: 'history',
    });
  } else if (focusSubject && subjectAverages.length > 1) {
    callouts.push({
      id: 'hist-sp',
      zone: 'sidepod',
      zoneLabel: 'SIDEPOD · GRIP',
      sectorTag: focusSubject.subject.toUpperCase(),
      phrase: `Find extra aero grip in ${focusSubject.subject} before next race.`,
      metricBadge: `${focusSubject.avg}% AVG`,
      accent: 'blue',
      cameraAzimuth: -1.15,
      source: 'history',
    });
  } else {
    callouts.push({
      id: 'hist-sp',
      zone: 'sidepod',
      zoneLabel: 'SIDEPOD · GRIP',
      sectorTag: 'CONSISTENCY',
      phrase: `Push flat-out on ${latest.subject} drills — build championship stint.`,
      metricBadge: `${attempts.length} LOGGED`,
      accent: 'blue',
      cameraAzimuth: -1.15,
      source: 'history',
    });
  }

  // 4. REAR WING / DRS — Strongest subject / P1 celebration or target push
  if (bestSubject && bestSubject.avg >= 75) {
    callouts.push({
      id: 'hist-rw',
      zone: 'rear_wing',
      zoneLabel: 'REAR WING · DRS',
      sectorTag: bestSubject.subject.toUpperCase(),
      phrase: `DRS wide open on ${bestSubject.subject} — purple sector pace!`,
      metricBadge: `${bestSubject.avg}% P1`,
      accent: 'silver',
      cameraAzimuth: 2.55,
      source: 'history',
    });
  } else if (profile?.goal) {
    callouts.push({
      id: 'hist-rw',
      zone: 'rear_wing',
      zoneLabel: 'REAR WING · DRS',
      sectorTag: 'TARGET',
      phrase: `Full throttle toward ${shortenTopic(profile.goal)} — deploy DRS!`,
      metricBadge: 'RACE GOAL',
      accent: 'silver',
      cameraAzimuth: 2.55,
      source: 'history',
    });
  } else {
    callouts.push({
      id: 'hist-rw',
      zone: 'rear_wing',
      zoneLabel: 'REAR WING · DRS',
      sectorTag: latest.subject.toUpperCase(),
      phrase: `Deploy DRS on next ${latest.subject} lap — purple sector incoming.`,
      metricBadge: 'NEXT LAP',
      accent: 'silver',
      cameraAzimuth: 2.55,
      source: 'history',
    });
  }

  return callouts;
}
