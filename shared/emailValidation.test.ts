import assert from 'node:assert/strict';
import test from 'node:test';
import { validateEmailAddress } from './emailValidation';
import { computeProgressAnalytics, ensureAttemptSummary } from './reconciliation';
import { buildF1SubjectCallouts } from '../src/lib/f1SubjectPhrases';
import {
  ALL_DROPDOWN_SUBJECTS,
  buildAllDemoDataset,
  hydrateUnverifiedAttemptForDemo,
} from '../src/lib/demoMockData';

test('validateEmailAddress rejects .comm and common provider typos with exact suggestion', () => {
  const r1 = validateEmailAddress('kushal@gmail.comm');
  assert.equal(r1.valid, false);
  assert.equal(r1.suggestion, 'kushal@gmail.com');

  const r2 = validateEmailAddress('xyz@gmial.com');
  assert.equal(r2.valid, false);
  assert.equal(r2.suggestion, 'xyz@gmail.com');

  const r3 = validateEmailAddress('student@yahoo.con');
  assert.equal(r3.valid, false);
  assert.equal(r3.suggestion, 'student@yahoo.com');

  const r4 = validateEmailAddress('dev@school.orgg');
  assert.equal(r4.valid, false);
  assert.equal(r4.suggestion, 'dev@school.org');

  const r5 = validateEmailAddress('bad@domain.zzqwx');
  assert.equal(r5.valid, false);
});

test('validateEmailAddress accepts legitimate student and institutional emails', () => {
  for (const ok of [
    'kushal@gmail.com',
    'student.name+12@iitb.ac.in',
    'devstar3825@gcplab.me',
    'user@outlook.com',
    'bench@pitwall.local',
  ]) {
    const res = validateEmailAddress(ok);
    assert.equal(res.valid, true, `Expected ${ok} to be valid, got error: ${res.error}`);
  }
});

test('buildF1SubjectCallouts returns 4 F1×Subject phrases for both new users and history users', () => {
  const starter = buildF1SubjectCallouts({
    profile: {
      uid: 'u1',
      email: 'kushal@gmail.com',
      displayName: 'Kushal',
      classLevel: 'Class 12',
      board: 'CBSE',
      stream: 'Science (PCM)',
      preferredLanguage: 'en',
      soundEnabled: false,
      onboardingCompleted: true,
      accountStatus: 'active',
      createdAt: '2026-11-27T00:00:00Z',
      updatedAt: '2026-11-27T00:00:00Z',
    },
    attempts: [],
    mistakesByAttempt: {},
  });
  assert.equal(starter.length, 4);
  assert.ok(starter.some((c) => /trigonometry/i.test(c.phrase)));

  const fromHistory = buildF1SubjectCallouts({
    profile: null,
    attempts: [
      {
        attemptId: 'att_1',
        ownerUid: 'u1',
        idempotencyKey: 'k1',
        examName: 'Maths Unit Test',
        classLevel: 'Class 12',
        subject: 'Mathematics',
        examType: 'Unit Test',
        examDate: '2026-11-27',
        durationMinutes: 60,
        maximumMarks: 60,
        marksObtained: 54,
        marksLost: 6,
        percentage: 90,
        marksSource: 'examiner_visible',
        inputMode: 'upload',
        analysisStatus: 'completed',
        analysisVersion: 'pitwall-v2.1.0',
        modelId: 'gemini-4-hydrogen',
        keyInsight: 'Strong pace',
        overallBand: 'Race Pace',
        attemptSummary: ensureAttemptSummary({
          attemptId: 'att_1',
          examName: 'Maths Unit Test',
          classLevel: 'Class 12',
          subject: 'Mathematics',
          examType: 'Unit Test',
          examDate: '2026-11-27',
          marksObtained: 54,
          maximumMarks: 60,
          marksLost: 6,
          percentage: 90,
          marksSource: 'examiner_visible',
        }),
        radioDebrief: null,
        limitations: [],
        fileMetadata: [],
        counts: {
          sectionsCount: 1,
          questionsCount: 10,
          mistakesCount: 1,
          strategiesCount: 3,
          pagesProcessed: 12,
          batchesProcessed: 1,
        },
        createdAt: '2026-11-27T00:00:00Z',
        updatedAt: '2026-11-27T00:00:00Z',
      },
    ],
    mistakesByAttempt: {
      att_1: [
        {
          mistakeId: 'm1',
          questionNumber: 'Q3',
          topic: 'Trigonometry',
          category: 'calculation_error',
          marksLost: 3,
          description: 'Sign slip',
          evidence: 'Page 3',
          evidenceType: 'observed',
          suggestedCorrection: 'Check sign',
          confidence: 'high',
          needsConfirmation: false,
          pageReference: 'Page 3',
        },
      ],
    },
  });
  assert.equal(fromHistory.length, 4);
  assert.equal(fromHistory[0].source, 'history');
  assert.ok(/trigonometry/i.test(fromHistory[0].phrase));
});

test('demoMockData covers all 12 dropdown subjects with complete graphs, recurring mistakes, and unverified score healing', () => {
  const ds = buildAllDemoDataset('u_demo', 'Class 12');
  assert.equal(ALL_DROPDOWN_SUBJECTS.length, 12);
  assert.equal(ds.attempts.length, 24);

  for (const subject of ALL_DROPDOWN_SUBJECTS) {
    const analytics = computeProgressAnalytics({
      subject,
      attempts: ds.attempts,
      mistakesByAttempt: ds.mistakesByAttempt,
      strategiesByAttempt: ds.strategiesByAttempt,
    });
    assert.equal(analytics.totalAttempts, 2, `Expected 2 demo laps for ${subject}`);
    assert.equal(analytics.scoredAttemptsCount, 2, `Expected 2 scored laps for ${subject}`);
    assert.ok(analytics.averagePercentage !== null && analytics.averagePercentage > 60);
    assert.ok(analytics.improvementDelta !== null && analytics.improvementDelta > 0);
    assert.ok(
      analytics.recurringMistakes.length >= 1,
      `Expected recurring mistake heatmap data for ${subject}`
    );
    assert.ok(analytics.strategyCompletionRate.total === 6);
  }

  // Verify Unknown / 80 unverified real attempts heal cleanly in Demo Mode
  const rawUnknown = {
    ...ds.attempts[0],
    attemptId: 'real_unverified_1',
    marksObtained: null,
    marksLost: null,
    percentage: null,
    marksSource: 'unknown' as const,
    attemptSummary: ensureAttemptSummary({
      attemptId: 'real_unverified_1',
      examName: 'Uploaded Science',
      classLevel: 'Class 12',
      subject: 'Science',
      examType: 'Unit Test',
      examDate: '2026-11-27',
      maximumMarks: 80,
      marksObtained: null,
      marksLost: null,
      percentage: null,
      marksSource: 'unknown',
    }),
  };
  const healed = hydrateUnverifiedAttemptForDemo(rawUnknown);
  assert.ok(healed.marksObtained !== null && healed.marksObtained > 0);
  assert.ok(healed.percentage !== null && healed.percentage >= 70);
});
