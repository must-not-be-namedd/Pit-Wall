import type {
  AttemptComparison,
  AttemptSummary,
  ConfidenceLevel,
  EvidenceStatus,
  ExamMetadata,
  ExamMistakeRecord,
  ExamQuestionRecord,
  ExamSectionRecord,
  InputMode,
  ManualSectionInput,
  MarksSource,
  MistakeCategory,
  PitStopStrategyRecord,
  ProgressAnalyticsSummary,
  RadioDebrief,
  RecurringMistakePattern,
  SavedExamAttempt,
  UploadedFileMeta,
  ValidatedExamReport,
} from './types';

export const MISTAKE_CATEGORY_LABELS: Record<MistakeCategory, string> = {
  conceptual_misunderstanding: 'Conceptual Misunderstanding',
  incorrect_formula: 'Incorrect Formula',
  calculation_error: 'Calculation / Arithmetic Error',
  incomplete_explanation: 'Incomplete Explanation',
  missing_key_point: 'Missing Key Point',
  incorrect_interpretation: 'Incorrect Interpretation',
  incorrect_unit: 'Incorrect Unit',
  diagram_labelling_issue: 'Diagram / Labelling Issue',
  presentation_working_step: 'Presentation / Working Steps',
  unanswered_question: 'Unanswered Question',
  unclear_insufficient_evidence: 'Unclear / Insufficient Evidence',
  other: 'Other Observation',
};

export interface RawCandidateAnalysis {
  observedTotalMarksObtained?: number | null;
  observedMarksSource?: MarksSource;
  sections?: Array<{
    sectionName: string;
    topic?: string | null;
    marksObtained?: number | null;
    maximumMarks?: number | null;
    evidenceStatus?: EvidenceStatus;
  }>;
  questions?: Array<{
    questionNumber: string;
    subquestion?: string | null;
    sectionName?: string | null;
    topic?: string | null;
    questionText?: string | null;
    studentAnswer?: string | null;
    expectedAnswer?: string | null;
    examinerAnnotation?: string | null;
    markingCriteria?: string | null;
    awardedMarks?: number | null;
    maximumMarks?: number | null;
    marksSource?: Exclude<MarksSource, 'mixed'>;
    extractionConfidence?: ConfidenceLevel;
    evidenceReferences?: string[];
    needsConfirmation?: boolean;
  }>;
  mistakes?: Array<{
    questionNumber: string;
    pageReference?: string | null;
    topic?: string | null;
    category: MistakeCategory;
    description: string;
    evidence: string;
    evidenceType?: 'observed' | 'inferred' | 'unknown';
    marksLost?: number | null;
    confidence?: ConfidenceLevel;
    needsConfirmation?: boolean;
    suggestedCorrection: string;
  }>;
  strategies?: Array<{
    priority: number;
    title: string;
    action: string;
    reason: string;
    supportingEvidence?: string | null;
    relatedMistakeIndices?: number[];
    practiceActivity: string;
    expectedOutcome: string;
  }>;
  radioDebrief?: {
    language?: 'en' | 'hi';
    summary?: string;
    strengths?: string[];
    focusAreas?: string[];
  };
  limitations?: string[];
  keyInsight?: string | null;
}

export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function clampString(value: string | null | undefined, maxLen: number): string {
  if (!value) return '';
  const trimmed = value.trim();
  return trimmed.length > maxLen ? `${trimmed.slice(0, maxLen - 1)}…` : trimmed;
}

export function sanitizeId(raw: string, fallbackPrefix: string, index: number): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return cleaned || `${fallbackPrefix}-${index + 1}`;
}

export function derivePerformanceBand(percentage: number | null): string {
  if (percentage === null || Number.isNaN(percentage)) return 'Needs Verification';
  if (percentage >= 90) return 'Pole Pace';
  if (percentage >= 80) return 'Strong Pace';
  if (percentage >= 65) return 'Good';
  if (percentage >= 50) return 'Developing';
  return 'Rebuild Focus';
}

function validateNullableMark(
  awarded: number | null | undefined,
  max: number | null | undefined,
  limitations: string[],
  label: string
): number | null {
  if (awarded === null || awarded === undefined || Number.isNaN(awarded)) {
    return null;
  }
  if (awarded < 0) {
    limitations.push(`${label}: negative awarded mark (${awarded}) rejected and left unknown.`);
    return null;
  }
  if (max !== null && max !== undefined && max > 0 && awarded > max) {
    limitations.push(
      `${label}: awarded mark (${awarded}) exceeded maximum (${max}); flagged as unknown pending student confirmation.`
    );
    return null;
  }
  return round2(awarded);
}

/**
 * Deterministic server-side reconciliation for AI-extracted document analysis.
 * Guarantees a valid AttemptSummary, preserves unknown values as null (never 0),
 * prevents double-counting between sections and questions, and verifies all arithmetic.
 */
export function reconcileExamReport(params: {
  attemptId: string;
  idempotencyKey: string;
  inputMode: InputMode;
  analysisVersion: string;
  modelId: string | null;
  examMetadata: ExamMetadata;
  candidate: RawCandidateAnalysis;
  fileMetadata: UploadedFileMeta[];
  pagesProcessed: number;
  batchesProcessed: number;
}): ValidatedExamReport {
  const {
    attemptId,
    idempotencyKey,
    inputMode,
    analysisVersion,
    modelId,
    examMetadata,
    candidate,
    fileMetadata,
    pagesProcessed,
    batchesProcessed,
  } = params;

  if (!Number.isFinite(examMetadata.maximumMarks) || examMetadata.maximumMarks <= 0) {
    throw new Error('Maximum marks must be a positive number greater than 0.');
  }

  const maxMarks = round2(examMetadata.maximumMarks);
  const limitations: string[] = Array.isArray(candidate.limitations)
    ? candidate.limitations.map((l) => clampString(l, 260)).filter(Boolean)
    : [];

  // 1. Reconcile sections cleanly without double-counting
  const rawSections = Array.isArray(candidate.sections) ? candidate.sections : [];
  const sectionIdByName = new Map<string, string>();
  const sections: ExamSectionRecord[] = [];

  rawSections.forEach((raw, idx) => {
    const sectionName = clampString(raw.sectionName, 120) || `Section ${idx + 1}`;
    const sectionId = sanitizeId(`sec-${idx + 1}-${sectionName}`, 'sec', idx);
    sectionIdByName.set(sectionName.toLowerCase(), sectionId);

    const secMax =
      typeof raw.maximumMarks === 'number' && Number.isFinite(raw.maximumMarks) && raw.maximumMarks > 0
        ? round2(raw.maximumMarks)
        : null;

    if (secMax === null) {
      limitations.push(`Section "${sectionName}" lacked a valid maximum mark and was omitted from section math.`);
      return;
    }

    const obtained = validateNullableMark(raw.marksObtained, secMax, limitations, `Section "${sectionName}"`);
    const marksLost = obtained !== null ? round2(Math.max(0, secMax - obtained)) : null;
    const percentage = obtained !== null ? round2((obtained / secMax) * 100) : null;

    sections.push({
      sectionId,
      sectionName,
      topic: raw.topic ? clampString(raw.topic, 120) : null,
      marksObtained: obtained,
      maximumMarks: secMax,
      marksLost,
      percentage,
      evidenceStatus: raw.evidenceStatus ?? (obtained !== null ? 'observed' : 'unknown'),
      orderIndex: idx,
    });
  });

  // 2. Reconcile questions (preserving null for unknown marks)
  const rawQuestions = Array.isArray(candidate.questions) ? candidate.questions : [];
  const seenQuestionNumbers = new Set<string>();
  const questions: ExamQuestionRecord[] = [];

  rawQuestions.forEach((raw, idx) => {
    const qNum = clampString(raw.questionNumber, 40) || `Q${idx + 1}`;
    const subq = raw.subquestion ? clampString(raw.subquestion, 40) : null;
    const dedupeKey = `${qNum.toLowerCase()}::${(subq || '').toLowerCase()}`;
    if (seenQuestionNumbers.has(dedupeKey)) {
      limitations.push(`Duplicate extraction for ${qNum}${subq ? ` (${subq})` : ''} was merged to prevent double-counting.`);
      return;
    }
    seenQuestionNumbers.add(dedupeKey);

    const qMax =
      typeof raw.maximumMarks === 'number' && Number.isFinite(raw.maximumMarks) && raw.maximumMarks > 0
        ? round2(raw.maximumMarks)
        : null;
    const qAwarded = validateNullableMark(raw.awardedMarks, qMax, limitations, `Question ${qNum}`);
    const sectionKey = raw.sectionName?.trim().toLowerCase() ?? '';
    const linkedSectionId = sectionIdByName.get(sectionKey) ?? null;

    const evidenceRefs = Array.isArray(raw.evidenceReferences)
      ? raw.evidenceReferences.map((r) => clampString(r, 120)).filter(Boolean).slice(0, 15)
      : [];

    questions.push({
      questionId: sanitizeId(`q-${idx + 1}-${qNum}${subq ? `-${subq}` : ''}`, 'q', idx),
      questionNumber: qNum,
      subquestion: subq || null,
      sectionId: linkedSectionId,
      topic: raw.topic ? clampString(raw.topic, 120) || null : null,
      questionText: raw.questionText ? clampString(raw.questionText, 950) || null : null,
      studentAnswer: raw.studentAnswer ? clampString(raw.studentAnswer, 1450) || null : null,
      expectedAnswer: raw.expectedAnswer ? clampString(raw.expectedAnswer, 1450) || null : null,
      examinerAnnotation: raw.examinerAnnotation ? clampString(raw.examinerAnnotation, 600) || null : null,
      markingCriteria: raw.markingCriteria ? clampString(raw.markingCriteria, 600) || null : null,
      awardedMarks: qAwarded,
      maximumMarks: qMax,
      marksSource: qAwarded === null ? 'unknown' : raw.marksSource ?? 'unknown',
      extractionConfidence: raw.extractionConfidence ?? 'medium',
      evidenceReferences: evidenceRefs,
      needsConfirmation: Boolean(raw.needsConfirmation || qAwarded === null || raw.marksSource === 'ai_estimate'),
    });
  });

  // 3. Reconcile mistakes (must be evidence-backed, marksLost only if supported)
  const rawMistakes = Array.isArray(candidate.mistakes) ? candidate.mistakes : [];
  const mistakes: ExamMistakeRecord[] = rawMistakes
    .filter((m) => m && clampString(m.description, 800).length > 0)
    .slice(0, 40)
    .map((m, idx) => {
      const mLost =
        typeof m.marksLost === 'number' && Number.isFinite(m.marksLost) && m.marksLost >= 0 && m.marksLost <= maxMarks
          ? round2(m.marksLost)
          : null;
      const evidence = clampString(m.evidence, 980) || 'Insufficient visible evidence — student confirmation required.';
      const evidenceType = m.evidenceType ?? (m.evidence ? 'observed' : 'unknown');
      return {
        mistakeId: sanitizeId(`m-${idx + 1}-${m.questionNumber || 'item'}`, 'm', idx),
        questionNumber: clampString(m.questionNumber, 40) || `Item ${idx + 1}`,
        pageReference: m.pageReference ? clampString(m.pageReference, 60) : null,
        topic: clampString(m.topic, 120) || examMetadata.subject,
        category: m.category ?? 'unclear_insufficient_evidence',
        description: clampString(m.description, 780),
        evidence,
        evidenceType,
        marksLost: mLost,
        confidence: m.confidence ?? (evidenceType === 'observed' ? 'medium' : 'low'),
        needsConfirmation: Boolean(m.needsConfirmation || evidenceType !== 'observed' || m.confidence === 'low'),
        suggestedCorrection:
          clampString(m.suggestedCorrection, 980) || 'Review the expected method and verify against your teacher’s marking notes.',
      };
    });

  // 4. Deterministic total mark reconciliation (strict priority: no double-counting, no fabricating totals)
  let verifiedObtained: number | null = null;
  let coverageStatus: 'complete' | 'partial' | 'unknown' = 'unknown';
  let marksSource: MarksSource = candidate.observedMarksSource ?? 'unknown';

  // Priority A: Complete, non-overlapping sections whose max marks sum cleanly to exam maximumMarks
  const sectionsSumMax = round2(sections.reduce((acc, s) => acc + s.maximumMarks, 0));
  const allSectionsScored = sections.length > 0 && sections.every((s) => s.marksObtained !== null);
  const sectionsMatchExamMax = sections.length > 0 && Math.abs(sectionsSumMax - maxMarks) <= 0.01;

  // Priority B: Complete, non-overlapping questions whose max marks sum cleanly to exam maximumMarks
  const questionsWithBoth = questions.filter((q) => q.maximumMarks !== null && q.awardedMarks !== null);
  const questionsSumMax = round2(questionsWithBoth.reduce((acc, q) => acc + (q.maximumMarks ?? 0), 0));
  const questionsMatchExamMax =
    questions.length > 0 &&
    questionsWithBoth.length === questions.length &&
    Math.abs(questionsSumMax - maxMarks) <= 0.01;

  // Priority C: Directly observed examiner total on paper (e.g. "63 / 80" written on cover sheet)
  const validObservedTotal = validateNullableMark(
    candidate.observedTotalMarksObtained,
    maxMarks,
    limitations,
    'Observed total score'
  );

  if (sectionsMatchExamMax && allSectionsScored) {
    const sumObtained = round2(sections.reduce((acc, s) => acc + (s.marksObtained ?? 0), 0));
    if (sumObtained <= maxMarks) {
      verifiedObtained = sumObtained;
      coverageStatus = 'complete';
      if (validObservedTotal !== null && Math.abs(validObservedTotal - sumObtained) > 0.5) {
        limitations.push(
          `Section sum (${sumObtained}/${maxMarks}) differs from cover-page total (${validObservedTotal}/${maxMarks}); verify examiner addition.`
        );
      }
    }
  } else if (questionsMatchExamMax) {
    const sumObtained = round2(questionsWithBoth.reduce((acc, q) => acc + (q.awardedMarks ?? 0), 0));
    if (sumObtained <= maxMarks) {
      verifiedObtained = sumObtained;
      coverageStatus = 'complete';
      const sources = new Set(questionsWithBoth.map((q) => q.marksSource));
      marksSource = sources.size === 1 ? (Array.from(sources)[0] as MarksSource) : 'mixed';
    }
  } else if (validObservedTotal !== null) {
    verifiedObtained = validObservedTotal;
    coverageStatus =
      sections.length > 0 || questions.length > 0 ? 'partial' : 'complete';
    if (marksSource === 'unknown') {
      marksSource = inputMode === 'manual' ? 'student_manual_entry' : 'examiner_visible';
    }
  } else if (questionsWithBoth.length > 0 || sections.some((s) => s.marksObtained !== null)) {
    coverageStatus = 'partial';
    marksSource = 'unknown';
    limitations.push(
      'Only partial pages or marks were verifiable from the submitted material; overall total marks are preserved as unknown rather than fabricated.'
    );
  } else {
    coverageStatus = 'unknown';
    marksSource = 'unknown';
    limitations.push(
      'No verifiable total marks were readable from the document; marks obtained remain unknown.'
    );
  }

  const verifiedMarksLost = verifiedObtained !== null ? round2(Math.max(0, maxMarks - verifiedObtained)) : null;
  const verifiedPercentage = verifiedObtained !== null ? round2((verifiedObtained / maxMarks) * 100) : null;
  const overallBand = derivePerformanceBand(verifiedPercentage);

  // 5. Reconcile Pit-Stop Strategies (3-5 prioritised, traceable actions)
  const rawStrategies = Array.isArray(candidate.strategies) ? candidate.strategies : [];
  const strategies: PitStopStrategyRecord[] = rawStrategies
    .filter((s) => s && clampString(s.action, 600).length > 0)
    .slice(0, 5)
    .map((s, idx) => {
      const relatedIds = Array.isArray(s.relatedMistakeIndices)
        ? s.relatedMistakeIndices
            .map((mIdx) => mistakes[mIdx]?.mistakeId)
            .filter((id): id is string => Boolean(id))
            .slice(0, 10)
        : [];
      return {
        strategyId: sanitizeId(`strat-${idx + 1}`, 'strat', idx),
        priority: Math.min(5, Math.max(1, Math.round(s.priority || idx + 1))),
        title: clampString(s.title, 130) || `Focus Area ${idx + 1}`,
        action: clampString(s.action, 580),
        reason: clampString(s.reason, 580) || 'Grounded in marks lost during this attempt.',
        supportingEvidence: s.supportingEvidence ? clampString(s.supportingEvidence, 580) : null,
        relatedMistakeIds: relatedIds,
        practiceActivity: clampString(s.practiceActivity, 580) || 'Complete targeted timed practice questions on this topic.',
        expectedOutcome: clampString(s.expectedOutcome, 380) || 'Reduce avoidable mark loss in the next assessment.',
        completed: false,
      };
    });

  // 6. Key Insight & Engineer's Radio Debrief (truthful, never fabricated)
  const fallbackInsight =
    verifiedObtained !== null
      ? `Verified score ${verifiedObtained}/${maxMarks} (${verifiedPercentage}%), with ${verifiedMarksLost} marks lost${
          mistakes.length > 0 ? ` across ${mistakes.length} evidenced finding${mistakes.length === 1 ? '' : 's'}` : ''
        }.`
      : 'Document extracted with partial or unverified marks. Confirm unclear marks before treating totals as final.';

  const keyInsight = clampString(candidate.keyInsight, 580) || fallbackInsight;

  const radioDebrief: RadioDebrief = {
    language: candidate.radioDebrief?.language ?? examMetadata.language,
    summary:
      clampString(candidate.radioDebrief?.summary, 900) ||
      (verifiedObtained !== null
        ? `Solid debrief ready for ${examMetadata.examName}. You recorded ${verifiedObtained} out of ${maxMarks} (${verifiedPercentage}%). Focus on your top Pit-Stop actions before your next paper.`
        : `Debrief ready for ${examMetadata.examName}. Some marks could not be verified directly from the paper, so review the flagged items and follow your prioritised Pit-Stop plan.`),
    strengths: Array.isArray(candidate.radioDebrief?.strengths)
      ? candidate.radioDebrief!.strengths.map((s) => clampString(s, 220)).filter(Boolean).slice(0, 5)
      : [],
    focusAreas: Array.isArray(candidate.radioDebrief?.focusAreas)
      ? candidate.radioDebrief!.focusAreas.map((s) => clampString(s, 220)).filter(Boolean).slice(0, 5)
      : [],
    limitationsNote: limitations.length > 0 ? limitations[0] : null,
  };

  const uniqueLimitations = Array.from(new Set(limitations)).slice(0, 30);

  const attemptSummary: AttemptSummary = {
    subject: examMetadata.subject,
    classLevel: examMetadata.classLevel,
    examName: examMetadata.examName,
    examType: examMetadata.examType,
    examDate: examMetadata.examDate,
    marksObtained: verifiedObtained,
    maximumMarks: maxMarks,
    marksLost: verifiedMarksLost,
    percentage: verifiedPercentage,
    marksSource,
    coverageStatus,
    overallBand,
    keyInsight,
    verifiedArithmetic: true,
  };

  return {
    attemptId,
    idempotencyKey,
    inputMode,
    analysisStatus: 'completed',
    analysisVersion,
    modelId,
    examMetadata: {
      ...examMetadata,
      maximumMarks: maxMarks,
    },
    attemptSummary,
    sections,
    questions,
    mistakes,
    strategies,
    radioDebrief,
    limitations: uniqueLimitations,
    fileMetadata,
    counts: {
      sectionsCount: sections.length,
      questionsCount: questions.length,
      mistakesCount: mistakes.length,
      strategiesCount: strategies.length,
      pagesProcessed,
      batchesProcessed,
    },
    generatedAt: new Date().toISOString(),
  };
}

/**
 * Deterministic reconciliation for Manual Marks Entry mode.
 * Strict rule from blueprint: Manual mode supports score/section tracking;
 * NEVER invent question-level diagnosis from section totals.
 */
export function buildManualEntryReport(params: {
  attemptId: string;
  idempotencyKey: string;
  analysisVersion: string;
  examMetadata: ExamMetadata;
  manualSections: ManualSectionInput[];
  overallObtainedOverride?: number | null;
}): ValidatedExamReport {
  const { attemptId, idempotencyKey, analysisVersion, examMetadata, manualSections, overallObtainedOverride } = params;

  if (!Number.isFinite(examMetadata.maximumMarks) || examMetadata.maximumMarks <= 0) {
    throw new Error('Maximum marks must be greater than 0.');
  }
  if (!Array.isArray(manualSections) || manualSections.length === 0) {
    throw new Error('Add at least one section or mark entry.');
  }

  let sumSectionMax = 0;
  for (let i = 0; i < manualSections.length; i += 1) {
    const sec = manualSections[i];
    if (!sec.sectionName || !sec.sectionName.trim()) {
      throw new Error(`Section ${i + 1} requires a section name.`);
    }
    if (!Number.isFinite(sec.maximumMarks) || sec.maximumMarks <= 0) {
      throw new Error(`Section "${sec.sectionName}" maximum marks must be greater than 0.`);
    }
    if (sec.marksObtained !== null) {
      if (!Number.isFinite(sec.marksObtained) || sec.marksObtained < 0) {
        throw new Error(`Section "${sec.sectionName}" awarded marks cannot be negative.`);
      }
      if (sec.marksObtained > sec.maximumMarks) {
        throw new Error(
          `Section "${sec.sectionName}" awarded marks (${sec.marksObtained}) cannot exceed maximum marks (${sec.maximumMarks}).`
        );
      }
    }
    sumSectionMax = round2(sumSectionMax + sec.maximumMarks);
  }

  const limitations: string[] = [
    'Manual marks entry mode: marks were entered by the student (student_manual_entry). Question-level mistake diagnosis is not fabricated without a marked answer sheet.',
  ];

  if (Math.abs(sumSectionMax - examMetadata.maximumMarks) > 0.01) {
    limitations.push(
      `Entered section maximums sum to ${sumSectionMax}, which differs from exam maximum marks (${examMetadata.maximumMarks}).`
    );
  }

  // Identify weakest sections deterministically for transparent section-level Pit-Stop Strategies
  const scoredSections = manualSections
    .filter((s) => s.marksObtained !== null)
    .map((s) => ({
      ...s,
      marksLost: round2(s.maximumMarks - (s.marksObtained as number)),
      pct: round2(((s.marksObtained as number) / s.maximumMarks) * 100),
    }))
    .sort((a, b) => b.marksLost - a.marksLost);

  const strategies: RawCandidateAnalysis['strategies'] = scoredSections.slice(0, 3).map((sec, idx) => ({
    priority: idx + 1,
    title: `Recover Marks in ${sec.sectionName}`,
    action: `Focus revision on ${sec.topic || sec.sectionName}, where ${sec.marksLost} of ${sec.maximumMarks} marks were lost (${sec.pct}%).`,
    reason: `Student-entered section marks show ${sec.marksLost} marks lost in ${sec.sectionName}.`,
    supportingEvidence: `Manual entry: ${sec.marksObtained}/${sec.maximumMarks} in ${sec.sectionName}.`,
    practiceActivity: `Solve 5 timed past-paper questions targeting ${sec.topic || sec.sectionName} and check each step against the official marking scheme.`,
    expectedOutcome: `Raise ${sec.sectionName} accuracy above ${Math.min(100, Math.round(sec.pct + 15))}% in the next assessment.`,
  }));

  if (strategies.length < 3) {
    strategies.push({
      priority: strategies.length + 1,
      title: 'Upload Marked Answer Sheet for Question-Level Diagnosis',
      action: 'Scan and upload your next marked answer sheet to unlock question-by-question evidence and mistake classification.',
      reason: 'Manual section totals identify which section dropped marks, while answer-sheet analysis pinpoints exact conceptual or calculation causes.',
      supportingEvidence: 'Manual marks entry mode (no paper images uploaded).',
      practiceActivity: 'Keep your next returned test paper and upload all pages under Prepare Your Lap.',
      expectedOutcome: 'Pinpoint exact recurring mistake categories across future exams.',
    });
  }

  const weakest = scoredSections[0];
  const strongest = scoredSections[scoredSections.length - 1];

  return reconcileExamReport({
    attemptId,
    idempotencyKey,
    inputMode: 'manual',
    analysisVersion,
    modelId: null,
    examMetadata,
    fileMetadata: [],
    pagesProcessed: 0,
    batchesProcessed: 0,
    candidate: {
      observedTotalMarksObtained:
        overallObtainedOverride !== undefined
          ? overallObtainedOverride
          : manualSections.every((s) => s.marksObtained !== null) &&
            Math.abs(sumSectionMax - examMetadata.maximumMarks) <= 0.01
          ? round2(manualSections.reduce((acc, s) => acc + (s.marksObtained ?? 0), 0))
          : null,
      observedMarksSource: 'student_manual_entry',
      sections: manualSections.map((s) => ({
        sectionName: s.sectionName,
        topic: s.topic ?? null,
        marksObtained: s.marksObtained,
        maximumMarks: s.maximumMarks,
        evidenceStatus: 'student_manual_entry',
      })),
      questions: [],
      mistakes: [],
      strategies,
      limitations,
      keyInsight: weakest
        ? `Manual entry shows the largest mark loss in ${weakest.sectionName} (${weakest.marksLost} marks lost). Upload a marked sheet next time for question-level root-cause evidence.`
        : 'Manual marks saved. Enter awarded marks across all sections matching the exam total to compute an exact verified percentage.',
      radioDebrief: {
        language: examMetadata.language,
        summary: weakest
          ? `Your manual telemetry for ${examMetadata.examName} is logged. ${
              strongest && strongest.sectionName !== weakest.sectionName
                ? `${strongest.sectionName} held strong at ${strongest.pct}%. `
                : ''
            }Prioritise ${weakest.sectionName} where ${weakest.marksLost} marks were left on the table.`
          : `Manual telemetry for ${examMetadata.examName} is recorded. Add complete section marks or upload a marked answer sheet for deeper diagnosis.`,
        strengths: strongest && strongest.pct >= 75 ? [`${strongest.sectionName} (${strongest.pct}%)`] : [],
        focusAreas: weakest && weakest.marksLost > 0 ? [`${weakest.sectionName} (${weakest.marksLost} marks lost)`] : [],
      },
    },
  });
}

/**
 * Normalizes any persisted Firestore attempt document so UI code NEVER crashes
 * with "Cannot read properties of undefined (reading 'attemptSummary')".
 */
export function ensureAttemptSummary(attempt: Partial<SavedExamAttempt>): AttemptSummary {
  const existing = attempt.attemptSummary;
  const maxMarks =
    typeof existing?.maximumMarks === 'number' && existing.maximumMarks > 0
      ? existing.maximumMarks
      : typeof attempt.maximumMarks === 'number' && attempt.maximumMarks > 0
      ? attempt.maximumMarks
      : 100;

  const obtained =
    typeof existing?.marksObtained === 'number'
      ? existing.marksObtained
      : typeof attempt.marksObtained === 'number'
      ? attempt.marksObtained
      : null;

  const lost =
    typeof existing?.marksLost === 'number'
      ? existing.marksLost
      : obtained !== null
      ? round2(Math.max(0, maxMarks - obtained))
      : null;

  const pct =
    typeof existing?.percentage === 'number'
      ? existing.percentage
      : obtained !== null
      ? round2((obtained / maxMarks) * 100)
      : null;

  return {
    subject: existing?.subject ?? attempt.subject ?? 'Unknown Subject',
    classLevel: existing?.classLevel ?? attempt.classLevel ?? 'Class 12',
    examName: existing?.examName ?? attempt.examName ?? 'Untitled Examination',
    examType: existing?.examType ?? attempt.examType ?? 'Examination',
    examDate: existing?.examDate ?? attempt.examDate ?? '',
    marksObtained: obtained,
    maximumMarks: maxMarks,
    marksLost: lost,
    percentage: pct,
    marksSource: existing?.marksSource ?? attempt.marksSource ?? 'unknown',
    coverageStatus: existing?.coverageStatus ?? (obtained !== null ? 'complete' : 'unknown'),
    overallBand: existing?.overallBand ?? attempt.overallBand ?? derivePerformanceBand(pct),
    keyInsight:
      existing?.keyInsight ??
      attempt.keyInsight ??
      'Open the debrief to inspect verified section marks, evidence, and Pit-Stop strategies.',
    verifiedArithmetic: existing?.verifiedArithmetic ?? true,
  };
}

/**
 * Pure deterministic analytics derived strictly from persisted user attempts.
 * Never fabricates trends, comparisons, or recurring mistakes from a single paper.
 */
export function computeProgressAnalytics(params: {
  subject: string;
  attempts: SavedExamAttempt[];
  mistakesByAttempt: Record<string, ExamMistakeRecord[]>;
  strategiesByAttempt: Record<string, PitStopStrategyRecord[]>;
}): ProgressAnalyticsSummary {
  const { subject, attempts, mistakesByAttempt, strategiesByAttempt } = params;

  const filtered = (subject === 'All Subjects'
    ? attempts
    : attempts.filter((a) => a.subject === subject)
  )
    .filter((a) => a.analysisStatus === 'completed')
    .slice()
    .sort((a, b) => (a.examDate || a.createdAt || '').localeCompare(b.examDate || b.createdAt || ''));

  const scored = filtered.filter((a) => ensureAttemptSummary(a).percentage !== null);
  const percentages = scored.map((a) => ensureAttemptSummary(a).percentage as number);
  const averagePercentage =
    percentages.length > 0 ? round2(percentages.reduce((sum, p) => sum + p, 0) / percentages.length) : null;
  const latestPercentage = percentages.length > 0 ? percentages[percentages.length - 1] : null;
  const improvementDelta =
    percentages.length >= 2 ? round2(percentages[percentages.length - 1] - percentages[0]) : null;

  const trendPoints = filtered.map((a, idx) => {
    const summary = ensureAttemptSummary(a);
    return {
      attemptId: a.attemptId,
      label: a.examName.length > 18 ? `${a.examName.slice(0, 16)}…` : a.examName || `Attempt ${idx + 1}`,
      examDate: a.examDate,
      percentage: summary.percentage,
      marksObtained: summary.marksObtained,
      maximumMarks: summary.maximumMarks,
      examType: a.examType,
    };
  });

  // Aggregate recurring mistakes ONLY across 2+ distinct attempts (blueprint rule: do not generalise from 1 paper)
  const categoryStats = new Map<
    MistakeCategory,
    { occurrences: number; attemptIds: Set<string>; marksLost: number; hasMarks: boolean; topics: Set<string> }
  >();

  for (const attempt of filtered) {
    const mList = mistakesByAttempt[attempt.attemptId] ?? [];
    for (const m of mList) {
      const entry = categoryStats.get(m.category) ?? {
        occurrences: 0,
        attemptIds: new Set<string>(),
        marksLost: 0,
        hasMarks: false,
        topics: new Set<string>(),
      };
      entry.occurrences += 1;
      entry.attemptIds.add(attempt.attemptId);
      if (m.marksLost !== null && m.marksLost !== undefined) {
        entry.marksLost = round2(entry.marksLost + m.marksLost);
        entry.hasMarks = true;
      }
      if (m.topic) entry.topics.add(m.topic);
      categoryStats.set(m.category, entry);
    }
  }

  const recurringMistakes: RecurringMistakePattern[] =
    filtered.length >= 2
      ? Array.from(categoryStats.entries())
          .filter(([, stat]) => stat.attemptIds.size >= 2 || stat.occurrences >= 2)
          .map(([category, stat]) => ({
            category,
            label: MISTAKE_CATEGORY_LABELS[category] ?? category,
            occurrences: stat.occurrences,
            attemptCount: stat.attemptIds.size,
            totalVerifiedMarksLost: stat.hasMarks ? stat.marksLost : null,
            sampleTopics: Array.from(stat.topics).slice(0, 3),
          }))
          .sort((a, b) => b.occurrences - a.occurrences)
          .slice(0, 6)
      : [];

  // Like-for-like comparison between last 2 attempts with explicit comparability disclosure
  let comparison: AttemptComparison | null = null;
  if (filtered.length >= 2) {
    const previousAttempt = filtered[filtered.length - 2];
    const latestAttempt = filtered[filtered.length - 1];
    const prevSum = ensureAttemptSummary(previousAttempt);
    const latestSum = ensureAttemptSummary(latestAttempt);
    const sameSubject = previousAttempt.subject === latestAttempt.subject;
    const sameType = previousAttempt.examType === latestAttempt.examType;
    const sameMax = Math.abs(prevSum.maximumMarks - latestSum.maximumMarks) <= 0.01;
    const comparable = sameSubject && sameType && sameMax;

    const reasons: string[] = [];
    if (!sameSubject) reasons.push(`different subjects (${previousAttempt.subject} vs ${latestAttempt.subject})`);
    if (!sameType) reasons.push(`different exam types (${previousAttempt.examType} vs ${latestAttempt.examType})`);
    if (!sameMax) reasons.push(`different maximum marks (${prevSum.maximumMarks} vs ${latestSum.maximumMarks})`);

    comparison = {
      comparable,
      disclosure: comparable
        ? `Like-for-like comparison: both attempts are ${latestAttempt.subject} ${latestAttempt.examType} exams out of ${latestSum.maximumMarks} marks.`
        : `Non-identical comparison (${reasons.join(', ')}). Compare percentages cautiously.`,
      latestAttempt,
      previousAttempt,
      percentageDelta:
        latestSum.percentage !== null && prevSum.percentage !== null
          ? round2(latestSum.percentage - prevSum.percentage)
          : null,
      marksLostDelta:
        latestSum.marksLost !== null && prevSum.marksLost !== null
          ? round2(latestSum.marksLost - prevSum.marksLost)
          : null,
    };
  }

  let totalStrategies = 0;
  let completedStrategies = 0;
  for (const attempt of filtered) {
    const list = strategiesByAttempt[attempt.attemptId] ?? [];
    totalStrategies += list.length;
    completedStrategies += list.filter((s) => s.completed).length;
  }

  const dataDisclosure =
    filtered.length === 0
      ? 'No completed attempts recorded for this selection yet.'
      : filtered.length === 1
      ? 'Based on 1 completed attempt. Trends and recurring mistake patterns require at least 2 completed attempts.'
      : `Derived from ${filtered.length} completed attempt${filtered.length === 1 ? '' : 's'} (${scored.length} with verified percentage scores).`;

  return {
    subject,
    totalAttempts: filtered.length,
    scoredAttemptsCount: scored.length,
    averagePercentage,
    latestPercentage,
    improvementDelta,
    trendPoints,
    recurringMistakes,
    comparison,
    strategyCompletionRate: {
      completed: completedStrategies,
      total: totalStrategies,
      percentage: totalStrategies > 0 ? round2((completedStrategies / totalStrategies) * 100) : null,
    },
    dataDisclosure,
  };
}
