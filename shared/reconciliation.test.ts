import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildManualEntryReport,
  computeProgressAnalytics,
  ensureAttemptSummary,
  reconcileExamReport,
} from './reconciliation';
import type { ExamMetadata, SavedExamAttempt } from './types';

const baseMeta: ExamMetadata = {
  examName: 'Mathematics Unit Test 2',
  classLevel: 'Class 12',
  subject: 'Mathematics',
  examType: 'Unit Test',
  examDate: '2026-11-15',
  durationMinutes: 90,
  maximumMarks: 80,
  language: 'en',
};

test('reconcileExamReport computes deterministic totals, marks lost, and percentage from complete sections', () => {
  const report = reconcileExamReport({
    attemptId: 'att-1',
    idempotencyKey: 'idem-1',
    inputMode: 'upload',
    analysisVersion: 'pitwall-v1.0.0',
    modelId: 'gemini-4-hydrogen',
    examMetadata: baseMeta,
    fileMetadata: [],
    pagesProcessed: 6,
    batchesProcessed: 1,
    candidate: {
      observedTotalMarksObtained: 63,
      observedMarksSource: 'examiner_visible',
      sections: [
        { sectionName: 'A. MCQs', marksObtained: 18, maximumMarks: 20, evidenceStatus: 'observed' },
        { sectionName: 'B. Short Answer', marksObtained: 22, maximumMarks: 30, evidenceStatus: 'observed' },
        { sectionName: 'C. Long Answer', marksObtained: 23, maximumMarks: 30, evidenceStatus: 'observed' },
      ],
      questions: [
        {
          questionNumber: 'Q.3 (b)',
          sectionName: 'B. Short Answer',
          awardedMarks: 1,
          maximumMarks: 3,
          marksSource: 'examiner_visible',
          extractionConfidence: 'high',
          evidenceReferences: ['Page 2'],
        },
      ],
      mistakes: [
        {
          questionNumber: 'Q.3 (b)',
          pageReference: 'Page 2',
          topic: 'Integration',
          category: 'calculation_error',
          description: 'Arithmetic sign error in final step.',
          evidence: 'Examiner circled -4 instead of +4 on Page 2.',
          evidenceType: 'observed',
          marksLost: 2,
          confidence: 'high',
          suggestedCorrection: 'Verify sign after substituting upper and lower limits.',
        },
      ],
      strategies: [
        {
          priority: 1,
          title: 'Reduce Calculation Errors',
          action: 'Add a 30-second sign check on definite integrals.',
          reason: 'Lost 2 marks on Q.3 (b) despite correct method.',
          relatedMistakeIndices: [0],
          practiceActivity: 'Solve 5 definite integrals with explicit limit checks.',
          expectedOutcome: 'Eliminate final-step arithmetic deductions.',
        },
      ],
    },
  });

  assert.equal(report.attemptSummary.marksObtained, 63);
  assert.equal(report.attemptSummary.marksLost, 17);
  assert.equal(report.attemptSummary.percentage, 78.75);
  assert.equal(report.attemptSummary.coverageStatus, 'complete');
  assert.equal(report.sections[0].percentage, 90);
  assert.equal(report.strategies[0].relatedMistakeIds.length, 1);
});

test('reconcileExamReport preserves unknown marks as null and never coerces them to zero', () => {
  const report = reconcileExamReport({
    attemptId: 'att-2',
    idempotencyKey: 'idem-2',
    inputMode: 'upload',
    analysisVersion: 'pitwall-v1.0.0',
    modelId: 'gemini-4-hydrogen',
    examMetadata: baseMeta,
    fileMetadata: [],
    pagesProcessed: 2,
    batchesProcessed: 1,
    candidate: {
      observedTotalMarksObtained: null,
      questions: [
        {
          questionNumber: 'Q1',
          awardedMarks: null,
          maximumMarks: 5,
          marksSource: 'unknown',
          extractionConfidence: 'low',
        },
      ],
    },
  });

  assert.equal(report.attemptSummary.marksObtained, null);
  assert.equal(report.attemptSummary.marksLost, null);
  assert.equal(report.attemptSummary.percentage, null);
  assert.equal(report.attemptSummary.marksSource, 'unknown');
  assert.equal(report.questions[0].awardedMarks, null);
  assert.equal(report.questions[0].needsConfirmation, true);
});

test('reconcileExamReport rejects awarded marks exceeding maximum or negative marks', () => {
  const report = reconcileExamReport({
    attemptId: 'att-3',
    idempotencyKey: 'idem-3',
    inputMode: 'upload',
    analysisVersion: 'pitwall-v1.0.0',
    modelId: 'gemini-4-hydrogen',
    examMetadata: baseMeta,
    fileMetadata: [],
    pagesProcessed: 1,
    batchesProcessed: 1,
    candidate: {
      observedTotalMarksObtained: 95,
      sections: [
        { sectionName: 'Section A', marksObtained: -2, maximumMarks: 40 },
        { sectionName: 'Section B', marksObtained: 50, maximumMarks: 40 },
      ],
    },
  });

  assert.equal(report.attemptSummary.marksObtained, null);
  assert.equal(report.sections[0].marksObtained, null);
  assert.equal(report.sections[1].marksObtained, null);
  assert.ok(report.limitations.length >= 3);
});

test('buildManualEntryReport validates bounds and never invents question-level mistakes', () => {
  assert.throws(
    () =>
      buildManualEntryReport({
        attemptId: 'm-bad',
        idempotencyKey: 'm-bad',
        analysisVersion: 'pitwall-v1.0.0',
        examMetadata: baseMeta,
        manualSections: [{ sectionName: 'Section A', marksObtained: 90, maximumMarks: 80 }],
      }),
    /cannot exceed maximum marks/
  );

  const report = buildManualEntryReport({
    attemptId: 'm-ok',
    idempotencyKey: 'm-ok',
    analysisVersion: 'pitwall-v1.0.0',
    examMetadata: baseMeta,
    manualSections: [
      { sectionName: 'MCQs', marksObtained: 18, maximumMarks: 20 },
      { sectionName: 'Short Answer', marksObtained: 24, maximumMarks: 30 },
      { sectionName: 'Long Answer', marksObtained: 22, maximumMarks: 30 },
    ],
  });

  assert.equal(report.attemptSummary.marksObtained, 64);
  assert.equal(report.attemptSummary.percentage, 80);
  assert.equal(report.attemptSummary.marksSource, 'student_manual_entry');
  assert.equal(report.mistakes.length, 0);
  assert.ok(report.strategies.length >= 3);
});

test('ensureAttemptSummary safely heals legacy records missing attemptSummary', () => {
  const healed = ensureAttemptSummary({
    attemptId: 'legacy-1',
    examName: 'Physics Pre-Board',
    subject: 'Physics',
    classLevel: 'Class 12',
    maximumMarks: 70,
    marksObtained: 56,
  });

  assert.equal(healed.marksObtained, 56);
  assert.equal(healed.marksLost, 14);
  assert.equal(healed.percentage, 80);
});

test('computeProgressAnalytics discloses non-comparability and requires 2+ attempts for recurring mistakes', () => {
  const att1: SavedExamAttempt = {
    attemptId: 'a1',
    ownerUid: 'u1',
    idempotencyKey: 'k1',
    examName: 'Unit Test 1',
    classLevel: 'Class 12',
    subject: 'Mathematics',
    examType: 'Unit Test',
    examDate: '2026-10-15',
    maximumMarks: 50,
    marksObtained: 35,
    marksLost: 15,
    percentage: 70,
    marksSource: 'examiner_visible',
    inputMode: 'upload',
    analysisStatus: 'completed',
    analysisVersion: 'v1',
    attemptSummary: ensureAttemptSummary({
      examName: 'Unit Test 1',
      subject: 'Mathematics',
      examType: 'Unit Test',
      examDate: '2026-10-15',
      maximumMarks: 50,
      marksObtained: 35,
    }),
    limitations: [],
    fileMetadata: [],
  };

  const singleProgress = computeProgressAnalytics({
    subject: 'Mathematics',
    attempts: [att1],
    mistakesByAttempt: {
      a1: [
        {
          mistakeId: 'm1',
          questionNumber: 'Q1',
          pageReference: 'Page 1',
          topic: 'Matrices',
          category: 'calculation_error',
          description: 'Sign slip',
          evidence: 'Line 3',
          evidenceType: 'observed',
          marksLost: 2,
          confidence: 'high',
          needsConfirmation: false,
          suggestedCorrection: 'Check sign',
        },
      ],
    },
    strategiesByAttempt: {},
  });

  assert.equal(singleProgress.recurringMistakes.length, 0);
  assert.equal(singleProgress.comparison, null);

  const att2: SavedExamAttempt = {
    ...att1,
    attemptId: 'a2',
    examName: 'Pre-Board 1',
    examType: 'Pre-Board',
    examDate: '2026-11-15',
    maximumMarks: 80,
    marksObtained: 64,
    marksLost: 16,
    percentage: 80,
    attemptSummary: ensureAttemptSummary({
      examName: 'Pre-Board 1',
      subject: 'Mathematics',
      examType: 'Pre-Board',
      examDate: '2026-11-15',
      maximumMarks: 80,
      marksObtained: 64,
    }),
  };

  const twoProgress = computeProgressAnalytics({
    subject: 'Mathematics',
    attempts: [att1, att2],
    mistakesByAttempt: {
      a1: [
        {
          mistakeId: 'm1',
          questionNumber: 'Q1',
          pageReference: 'Page 1',
          topic: 'Matrices',
          category: 'calculation_error',
          description: 'Sign slip',
          evidence: 'Line 3',
          evidenceType: 'observed',
          marksLost: 2,
          confidence: 'high',
          needsConfirmation: false,
          suggestedCorrection: 'Check sign',
        },
      ],
      a2: [
        {
          mistakeId: 'm2',
          questionNumber: 'Q4',
          pageReference: 'Page 3',
          topic: 'Calculus',
          category: 'calculation_error',
          description: 'Arithmetic slip',
          evidence: 'Line 2',
          evidenceType: 'observed',
          marksLost: 3,
          confidence: 'high',
          needsConfirmation: false,
          suggestedCorrection: 'Recheck arithmetic',
        },
      ],
    },
    strategiesByAttempt: {},
  });

  assert.equal(twoProgress.improvementDelta, 10);
  assert.equal(twoProgress.recurringMistakes.length, 1);
  assert.equal(twoProgress.recurringMistakes[0].totalVerifiedMarksLost, 5);
  assert.equal(twoProgress.comparison?.comparable, false);
  assert.match(twoProgress.comparison?.disclosure ?? '', /Non-identical comparison/);
});
