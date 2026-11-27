/**
 * Shared Pit Wall domain types, API contracts, and Firestore document shapes.
 */

export type ClassLevel = 'Class 10' | 'Class 12';
export type PreferredLanguage = 'en' | 'hi';
export type InputMode = 'upload' | 'manual';

export type MarksSource =
  | 'examiner_visible'
  | 'student_manual_entry'
  | 'ai_estimate'
  | 'mixed'
  | 'unknown';

export type EvidenceStatus =
  | 'observed'
  | 'inferred'
  | 'student_manual_entry'
  | 'partial'
  | 'unknown';

export type ConfidenceLevel = 'high' | 'medium' | 'low';

export type MistakeCategory =
  | 'conceptual_misunderstanding'
  | 'incorrect_formula'
  | 'calculation_error'
  | 'incomplete_explanation'
  | 'missing_key_point'
  | 'incorrect_interpretation'
  | 'incorrect_unit'
  | 'diagram_labelling_issue'
  | 'presentation_working_step'
  | 'unanswered_question'
  | 'unclear_insufficient_evidence'
  | 'other';

export type AnalysisJobState =
  | 'created'
  | 'draft'
  | 'uploading'
  | 'uploaded'
  | 'queued'
  | 'processing'
  | 'validating'
  | 'saving'
  | 'completed'
  | 'upload_failed'
  | 'analysis_failed'
  | 'validation_failed'
  | 'persistence_failed'
  | 'cancelled';

export type DocumentRole = 'answer_sheet' | 'question_paper' | 'marking_scheme';

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  photoURL?: string | null;
  classLevel: ClassLevel;
  board: string;
  stream?: string | null;
  institution?: string | null;
  goal?: string | null;
  preferredLanguage: PreferredLanguage;
  soundEnabled: boolean;
  onboardingCompleted: boolean;
  accountStatus: 'active' | 'deletion_requested';
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface ExamMetadata {
  examName: string;
  classLevel: ClassLevel;
  subject: string;
  examType: string;
  examDate: string;
  durationMinutes?: number | null;
  maximumMarks: number;
  language: PreferredLanguage;
}

export interface ManualSectionInput {
  sectionName: string;
  topic?: string;
  marksObtained: number | null;
  maximumMarks: number;
}

export interface UploadedFileMeta {
  uploadId: string;
  role: DocumentRole;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  pageCount: number;
  sha256Prefix?: string;
}

export interface UploadSessionStatus {
  uploadId: string;
  role: DocumentRole;
  fileName: string;
  mimeType: string;
  totalSizeBytes: number;
  totalChunks: number;
  chunkSizeBytes: number;
  receivedChunks: number[];
  receivedBytes: number;
  pageCount: number;
  status: 'uploading' | 'ready' | 'failed' | 'deleted';
  updatedAt: string;
}

export interface AttemptSummary {
  subject: string;
  classLevel: ClassLevel;
  examName: string;
  examType: string;
  examDate: string;
  marksObtained: number | null;
  maximumMarks: number;
  marksLost: number | null;
  percentage: number | null;
  marksSource: MarksSource;
  coverageStatus: 'complete' | 'partial' | 'unknown';
  overallBand: string;
  keyInsight: string;
  verifiedArithmetic: boolean;
}

export interface ExamSectionRecord {
  sectionId: string;
  sectionName: string;
  topic: string | null;
  marksObtained: number | null;
  maximumMarks: number;
  marksLost: number | null;
  percentage: number | null;
  evidenceStatus: EvidenceStatus;
  orderIndex: number;
}

export interface ExamQuestionRecord {
  questionId: string;
  questionNumber: string;
  subquestion?: string | null;
  sectionId: string | null;
  topic: string | null;
  questionText: string | null;
  studentAnswer: string | null;
  expectedAnswer: string | null;
  examinerAnnotation?: string | null;
  markingCriteria?: string | null;
  awardedMarks: number | null;
  maximumMarks: number | null;
  marksSource: Exclude<MarksSource, 'mixed'>;
  extractionConfidence: ConfidenceLevel;
  evidenceReferences: string[];
  needsConfirmation: boolean;
}

export interface ExamMistakeRecord {
  mistakeId: string;
  questionNumber: string;
  pageReference: string | null;
  topic: string;
  category: MistakeCategory;
  description: string;
  evidence: string;
  evidenceType: 'observed' | 'inferred' | 'unknown';
  marksLost: number | null;
  confidence: ConfidenceLevel;
  needsConfirmation: boolean;
  suggestedCorrection: string;
}

export interface PitStopStrategyRecord {
  strategyId: string;
  priority: number;
  title: string;
  action: string;
  reason: string;
  supportingEvidence: string | null;
  relatedMistakeIds: string[];
  practiceActivity: string;
  expectedOutcome: string;
  completed: boolean;
}

export interface RadioDebrief {
  language: PreferredLanguage;
  summary: string;
  strengths: string[];
  focusAreas: string[];
  limitationsNote: string | null;
}

export interface ValidatedExamReport {
  attemptId: string;
  idempotencyKey: string;
  inputMode: InputMode;
  analysisStatus: AnalysisJobState;
  analysisVersion: string;
  modelId: string | null;
  examMetadata: ExamMetadata;
  attemptSummary: AttemptSummary;
  sections: ExamSectionRecord[];
  questions: ExamQuestionRecord[];
  mistakes: ExamMistakeRecord[];
  strategies: PitStopStrategyRecord[];
  radioDebrief: RadioDebrief;
  limitations: string[];
  fileMetadata: UploadedFileMeta[];
  counts: {
    sectionsCount: number;
    questionsCount: number;
    mistakesCount: number;
    strategiesCount: number;
    pagesProcessed: number;
    batchesProcessed: number;
  };
  generatedAt: string;
}

export interface SavedExamAttempt {
  attemptId: string;
  ownerUid: string;
  idempotencyKey: string;
  examName: string;
  classLevel: ClassLevel;
  subject: string;
  examType: string;
  examDate: string;
  durationMinutes?: number | null;
  maximumMarks: number;
  marksObtained: number | null;
  marksLost: number | null;
  percentage: number | null;
  marksSource: MarksSource;
  inputMode: InputMode;
  analysisStatus: AnalysisJobState;
  analysisVersion: string;
  modelId?: string | null;
  keyInsight?: string | null;
  overallBand?: string | null;
  attemptSummary: AttemptSummary;
  radioDebrief?: RadioDebrief | null;
  limitations: string[];
  fileMetadata: UploadedFileMeta[];
  counts?: {
    sectionsCount: number;
    questionsCount: number;
    mistakesCount: number;
    strategiesCount: number;
    pagesProcessed?: number;
    batchesProcessed?: number;
  } | null;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface HydratedExamAttempt extends SavedExamAttempt {
  sections: ExamSectionRecord[];
  questions: ExamQuestionRecord[];
  mistakes: ExamMistakeRecord[];
  strategies: PitStopStrategyRecord[];
}

export interface DailyActivityRecord {
  activityDate: string; // YYYY-MM-DD
  ownerUid: string;
  analysisCount: number;
  strategiesCompletedCount: number;
  activityTypes: string[];
  timezone?: string | null;
  updatedAt?: string | null;
}

export interface AnalysisJobProgress {
  stage: AnalysisJobState;
  stageLabel: string;
  pagesTotal: number;
  pagesProcessed: number;
  batchesTotal: number;
  batchesCompleted: number;
  stageTimestamps: Partial<Record<AnalysisJobState, string>>;
}

export interface AnalysisJobResponse {
  jobId: string;
  attemptId: string;
  idempotencyKey: string;
  ownerUid: string;
  status: AnalysisJobState;
  progress: AnalysisJobProgress;
  retryCount?: number;
  error?: {
    code: string;
    message: string;
    recoverable: boolean;
  } | null;
  report?: ValidatedExamReport | null;
  createdAt: string;
  updatedAt: string;
}

export interface RecurringMistakePattern {
  category: MistakeCategory;
  label: string;
  occurrences: number;
  attemptCount: number;
  totalVerifiedMarksLost: number | null;
  sampleTopics: string[];
}

export interface AttemptComparison {
  comparable: boolean;
  disclosure: string;
  latestAttempt: SavedExamAttempt;
  previousAttempt: SavedExamAttempt;
  percentageDelta: number | null;
  marksLostDelta: number | null;
}

export interface ProgressAnalyticsSummary {
  subject: string;
  totalAttempts: number;
  scoredAttemptsCount: number;
  averagePercentage: number | null;
  latestPercentage: number | null;
  improvementDelta: number | null;
  trendPoints: Array<{
    attemptId: string;
    label: string;
    examDate: string;
    percentage: number | null;
    marksObtained: number | null;
    maximumMarks: number;
    examType: string;
  }>;
  recurringMistakes: RecurringMistakePattern[];
  comparison: AttemptComparison | null;
  strategyCompletionRate: {
    completed: number;
    total: number;
    percentage: number | null;
  };
  dataDisclosure: string;
}

export type DiagnosticStatus = 'pass' | 'fail' | 'unverified';

export interface DiagnosticCheckResult {
  id: string;
  name: string;
  status: DiagnosticStatus;
  latencyMs: number;
  endpoint?: string;
  httpStatus?: number;
  detail: string;
  errorDetails?: string;
  guidance?: string;
  timestamp: string;
}

export interface DiagnosticSuiteReport {
  generatedAt: string;
  environment: string;
  checks: DiagnosticCheckResult[];
}

export interface ModelResolutionStatus {
  selectedModel: string;
  source: 'env_override' | 'live_verified' | 'default_auto' | 'fallback_recovery';
  fallbackChain: string[];
  verifiedAccessible: boolean;
  note: string | null;
  checkedAt: string | null;
}

export interface RadioChatTurn {
  id: string;
  role: 'user' | 'engineer';
  content: string;
  createdAt: string;
  suggestedFollowUps?: string[];
  groundedAttemptId?: string | null;
  error?: boolean;
}

export interface RadioChatRequestPayload {
  message: string;
  history: Array<{ role: 'user' | 'engineer'; content: string }>;
  preferredLanguage?: PreferredLanguage;
  studentContext?: {
    displayName?: string;
    classLevel?: ClassLevel;
    board?: string;
    goal?: string | null;
  };
  activeAttempt?: HydratedExamAttempt | null;
  recentAttempts?: SavedExamAttempt[];
}

export interface RadioChatResponsePayload {
  ok: boolean;
  reply: string;
  modelId: string;
  suggestedFollowUps: string[];
  contextSummary: {
    hasActiveReport: boolean;
    activeExamName: string | null;
    historicalAttemptsCount: number;
  };
  requestId: string;
}
