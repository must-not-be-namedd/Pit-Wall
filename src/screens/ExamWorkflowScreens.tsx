import React, { Suspense, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  FileText,
  FileUp,
  Loader2,
  Plus,
  RefreshCw,
  ShieldAlert,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  AnalysisJobResponse,
  AnalysisJobState,
  ClassLevel,
  DocumentRole,
  ExamMetadata,
  InputMode,
  ManualSectionInput,
  PreferredLanguage,
  UploadedFileMeta,
  UserProfile,
} from '../../shared/types';
import {
  cancelAnalysisJob,
  createAnalysisJob,
  deleteUploadedFile,
  fetchAnalysisJob,
  reportJobPersistence,
  retryAnalysisJob,
  uploadFileInChunks,
} from '../lib/apiClient';
import { CircuitTrackTelemetrySvg, StartLightsIndicator } from '../components/MotorsportMotifs';
import { useSound } from '../context/SoundContext';

const LazyPitWall3DStage = React.lazy(() => import('../components/PitWall3DStage'));

const SUBJECT_PRESETS = [
  'Mathematics',
  'Physics',
  'Chemistry',
  'Biology',
  'English',
  'Computer Science',
  'Economics',
  'Accountancy',
  'Business Studies',
  'Social Science',
  'Science',
  'History',
];

const EXAM_TYPES = ['Unit Test', 'Class Test', 'Mid-Term', 'Pre-Board', 'Mock Board', 'Sample Paper', 'Practice Test'];

function StepHeader({ activeStep }: { activeStep: 1 | 2 | 3 }) {
  const steps = [
    { num: 1, label: 'Setup' },
    { num: 2, label: 'Upload / Marks' },
    { num: 3, label: 'Analyse' },
  ] as const;

  return (
    <div className="flex items-center justify-center gap-4 sm:gap-8 py-2">
      {steps.map((s, idx) => {
        const done = activeStep > s.num;
        const current = activeStep === s.num;
        return (
          <React.Fragment key={s.num}>
            <div className="flex items-center gap-2.5">
              <div
                className={`w-8 h-8 rounded-full flex items-center justify-center font-mono-tabular text-xs font-bold border ${
                  done
                    ? 'bg-[#00A9A5] border-[#00A9A5] text-[#081020]'
                    : current
                    ? 'bg-[#2D68BA] border-[#3B82F6] text-white'
                    : 'bg-[#0E1A30] border-[#1E3254] text-[#64748B]'
                }`}
              >
                {done ? <CheckCircle2 className="w-4 h-4" /> : s.num}
              </div>
              <span
                className={`text-xs sm:text-sm font-medium whitespace-nowrap ${
                  current || done ? 'text-white' : 'text-[#64748B]'
                }`}
              >
                {s.label}
              </span>
            </div>
            {idx < steps.length - 1 && (
              <div className={`w-8 sm:w-16 h-px ${activeStep > s.num ? 'bg-[#00A9A5]' : 'bg-[#1E3254]'}`} />
            )}
          </React.Fragment>
        );
      })}
    </div>
  );
}

// =============================================================================
// Screen 6: Prepare Your Lap (Exam Setup)
// =============================================================================
export function ExamSetupScreen({
  profile,
  initialMetadata,
  initialInputMode,
  onOpenDemoForSubject,
  onContinue,
}: {
  profile: UserProfile | null;
  initialMetadata: ExamMetadata | null;
  initialInputMode: InputMode;
  onOpenDemoForSubject?: (subject: string) => void;
  onContinue: (metadata: ExamMetadata, inputMode: InputMode) => void;
}) {
  const { playCue } = useSound();
  const today = new Date().toISOString().slice(0, 10);
  const [inputMode, setInputMode] = useState<InputMode>(initialInputMode);
  const [subject, setSubject] = useState(initialMetadata?.subject || 'Mathematics');
  const [customSubject, setCustomSubject] = useState('');
  const [examType, setExamType] = useState(initialMetadata?.examType || 'Unit Test');
  const [examName, setExamName] = useState(initialMetadata?.examName || '');
  const [classLevel, setClassLevel] = useState<ClassLevel>(
    initialMetadata?.classLevel || profile?.classLevel || 'Class 12'
  );
  const [examDate, setExamDate] = useState(initialMetadata?.examDate || today);
  const [durationMinutes, setDurationMinutes] = useState(
    initialMetadata?.durationMinutes ? String(initialMetadata.durationMinutes) : '180'
  );
  const [maximumMarks, setMaximumMarks] = useState(
    initialMetadata?.maximumMarks ? String(initialMetadata.maximumMarks) : '80'
  );
  const [language, setLanguage] = useState<PreferredLanguage>(
    initialMetadata?.language || profile?.preferredLanguage || 'en'
  );
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const resolvedSubject = subject === 'Other' ? customSubject.trim() : subject;
    if (!resolvedSubject) {
      setError('Specify the examination subject.');
      return;
    }
    const maxNum = Number(maximumMarks);
    if (!Number.isFinite(maxNum) || maxNum <= 0 || maxNum > 1000) {
      setError('Maximum marks must be a positive number between 1 and 1000.');
      return;
    }
    const durNum = durationMinutes.trim() ? Number(durationMinutes) : null;
    if (durNum !== null && (!Number.isFinite(durNum) || durNum < 1 || durNum > 600)) {
      setError('Duration must be between 1 and 600 minutes.');
      return;
    }

    playCue('confirm');
    const finalExamName = examName.trim() || `${resolvedSubject} — ${examType}`;
    onContinue(
      {
        examName: finalExamName,
        classLevel,
        subject: resolvedSubject,
        examType,
        examDate,
        durationMinutes: durNum,
        maximumMarks: maxNum,
        language,
      },
      inputMode
    );
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <StepHeader activeStep={1} />

      <form
        onSubmit={handleSubmit}
        className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6"
      >
        <div>
          <h2 className="font-display text-xl font-bold text-white">Prepare Your Lap</h2>
          <p className="text-sm text-[#94A3B8] mt-1">
            Choose whether to upload a marked answer sheet for Gemini diagnosis or log section marks manually.
          </p>
        </div>

        {/* Input Mode Selector */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3" role="radiogroup" aria-label="Evaluation mode">
          <button
            type="button"
            role="radio"
            aria-checked={inputMode === 'upload'}
            onClick={() => setInputMode('upload')}
            className={`text-left p-4 rounded-xl border transition-colors ${
              inputMode === 'upload'
                ? 'bg-[#102A56] border-[#3B82F6]'
                : 'bg-[#081020] border-[#1E3254] hover:border-[#2D68BA]/50'
            }`}
          >
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <FileUp className="w-4 h-4 text-[#F9C846]" />
              Upload Marked Answer Sheet
            </div>
            <p className="text-xs text-[#94A3B8] mt-1.5">
              Full multimodal Gemini extraction, question-level evidence, mistake diagnosis & Pit-Stop plan.
            </p>
          </button>

          <button
            type="button"
            role="radio"
            aria-checked={inputMode === 'manual'}
            onClick={() => setInputMode('manual')}
            className={`text-left p-4 rounded-xl border transition-colors ${
              inputMode === 'manual'
                ? 'bg-[#102A56] border-[#3B82F6]'
                : 'bg-[#081020] border-[#1E3254] hover:border-[#2D68BA]/50'
            }`}
          >
            <div className="flex items-center gap-2.5 text-sm font-semibold text-white">
              <ClipboardList className="w-4 h-4 text-[#22D3EE]" />
              Manual Marks Entry
            </div>
            <p className="text-xs text-[#94A3B8] mt-1.5">
              Enter section-wise marks directly for deterministic score tracking without uploading files.
            </p>
          </button>
        </div>

        {error && (
          <div role="alert" className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error}</span>
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="sm:col-span-2">
            <label htmlFor="exam-name" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Examination Name
            </label>
            <input
              id="exam-name"
              type="text"
              maxLength={140}
              value={examName}
              onChange={(e) => setExamName(e.target.value)}
              placeholder={`e.g. ${subject} — ${examType} 2`}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="exam-subject" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Subject *
            </label>
            <select
              id="exam-subject"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
            >
              {SUBJECT_PRESETS.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
              <option value="Other">Other Subject…</option>
            </select>
          </div>

          {subject === 'Other' ? (
            <div>
              <label htmlFor="exam-custom-subject" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Custom Subject Name *
              </label>
              <input
                id="exam-custom-subject"
                type="text"
                required
                maxLength={80}
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Enter subject name"
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              />
            </div>
          ) : (
            <div>
              <label htmlFor="exam-type" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
                Exam Type *
              </label>
              <select
                id="exam-type"
                value={examType}
                onChange={(e) => setExamType(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
              >
                {EXAM_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {t}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label htmlFor="exam-class" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Class *
            </label>
            <select
              id="exam-class"
              value={classLevel}
              onChange={(e) => setClassLevel(e.target.value as ClassLevel)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white focus:border-[#3B82F6] focus:outline-none"
            >
              <option value="Class 10">Class 10</option>
              <option value="Class 12">Class 12</option>
            </select>
          </div>

          <div>
            <label htmlFor="exam-date" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Exam Date *
            </label>
            <input
              id="exam-date"
              type="date"
              required
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white font-mono-tabular focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="exam-max" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Total Maximum Marks *
            </label>
            <input
              id="exam-max"
              type="number"
              required
              min={1}
              max={1000}
              step="0.5"
              value={maximumMarks}
              onChange={(e) => setMaximumMarks(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white font-mono-tabular focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="exam-duration" className="block text-xs font-medium text-[#94A3B8] mb-1.5">
              Duration in Minutes (Optional)
            </label>
            <input
              id="exam-duration"
              type="number"
              min={1}
              max={600}
              value={durationMinutes}
              onChange={(e) => setDurationMinutes(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-lg bg-[#081020] border border-[#1E3254] text-sm text-white font-mono-tabular focus:border-[#3B82F6] focus:outline-none"
            />
          </div>

          <div className="sm:col-span-2">
            <span className="block text-xs font-medium text-[#94A3B8] mb-1.5">Debrief Language</span>
            <div className="inline-grid grid-cols-2 gap-1 p-1 rounded-lg bg-[#081020] border border-[#1E3254]">
              <button
                type="button"
                onClick={() => setLanguage('en')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  language === 'en' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8]'
                }`}
              >
                English
              </button>
              <button
                type="button"
                onClick={() => setLanguage('hi')}
                className={`px-4 py-1.5 text-xs font-semibold rounded-md transition-colors ${
                  language === 'hi' ? 'bg-[#2D68BA] text-white' : 'text-[#94A3B8]'
                }`}
              >
                Hindi
              </button>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
          {onOpenDemoForSubject && (
            <button
              type="button"
              onClick={() => {
                playCue('confirm');
                onOpenDemoForSubject(subject === 'Other' ? 'Mathematics' : subject);
              }}
              className="inline-flex items-center gap-2 px-4 py-3 rounded-lg bg-[#081020] hover:bg-[#102A56] border border-[#00A9A5]/60 text-[#22D3EE] text-xs sm:text-sm font-semibold transition-colors"
            >
              Load Instant {subject === 'Other' ? 'Mathematics' : subject} Demo Report
            </button>
          )}
          <button
            type="submit"
            className="ml-auto inline-flex items-center gap-2 px-6 py-3 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors"
          >
            {inputMode === 'upload' ? 'Next: Upload Papers' : 'Next: Enter Section Marks'}
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </form>
    </div>
  );
}

// =============================================================================
// Screen 7: Paper Upload (Resumable Chunked + Interrupted Recovery) & Manual Entry
// =============================================================================
interface UploadingItem {
  localId: string;
  file: File;
  role: DocumentRole;
  fileName: string;
  sizeBytes: number;
  percent: number;
  status: 'uploading' | 'ready' | 'failed';
  uploadId?: string;
  resumable?: boolean;
  error?: string;
  meta?: UploadedFileMeta;
  abortController?: AbortController;
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function PaperUploadOrManualScreen({
  metadata,
  inputMode,
  onBack,
  onJobStarted,
}: {
  metadata: ExamMetadata;
  inputMode: InputMode;
  onBack: () => void;
  onJobStarted: (job: AnalysisJobResponse) => void;
}) {
  const { playCue } = useSound();
  const [items, setItems] = useState<UploadingItem[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const [sections, setSections] = useState<
    Array<{ id: string; sectionName: string; topic: string; marksObtained: string; maximumMarks: string }>
  >([
    {
      id: 's1',
      sectionName: 'Section A — MCQs / Objective',
      topic: '',
      marksObtained: '',
      maximumMarks: String(Math.round(metadata.maximumMarks * 0.25)),
    },
    {
      id: 's2',
      sectionName: 'Section B — Short Answer',
      topic: '',
      marksObtained: '',
      maximumMarks: String(Math.round(metadata.maximumMarks * 0.35)),
    },
    {
      id: 's3',
      sectionName: 'Section C — Long Answer',
      topic: '',
      marksObtained: '',
      maximumMarks: String(
        Math.max(
          1,
          metadata.maximumMarks -
            Math.round(metadata.maximumMarks * 0.25) -
            Math.round(metadata.maximumMarks * 0.35)
        )
      ),
    },
  ]);

  const executeFileUpload = async (
    localId: string,
    file: File,
    role: DocumentRole,
    existingUploadId?: string
  ) => {
    const controller = new AbortController();
    setItems((prev) =>
      prev.map((it) =>
        it.localId === localId
          ? { ...it, status: 'uploading', error: undefined, abortController: controller }
          : it
      )
    );

    try {
      const meta = await uploadFileInChunks({
        file,
        role,
        existingUploadId,
        signal: controller.signal,
        onSessionInitialized: (sessionUploadId) => {
          setItems((prev) =>
            prev.map((it) =>
              it.localId === localId ? { ...it, uploadId: sessionUploadId } : it
            )
          );
        },
        onProgress: (percent) => {
          setItems((prev) =>
            prev.map((it) => (it.localId === localId ? { ...it, percent } : it))
          );
        },
      });
      setItems((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? {
                ...it,
                percent: 100,
                status: 'ready',
                meta,
                uploadId: meta.uploadId,
                resumable: false,
                abortController: undefined,
              }
            : it
        )
      );
      playCue('confirm');
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Upload failed.';
      const resumable = Boolean((err as { resumable?: boolean })?.resumable);
      const savedUploadId = (err as { uploadId?: string })?.uploadId;
      setItems((prev) =>
        prev.map((it) =>
          it.localId === localId
            ? {
                ...it,
                status: 'failed',
                error: message,
                resumable,
                uploadId: savedUploadId || it.uploadId,
                abortController: undefined,
              }
            : it
        )
      );
      playCue('alert');
    }
  };

  const startUploadForRole = async (role: DocumentRole, fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setSubmitError(null);

    const files = Array.from(fileList);
    for (const file of files) {
      const localId = `loc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setItems((prev) => [
        ...prev,
        {
          localId,
          file,
          role,
          fileName: file.name,
          sizeBytes: file.size,
          percent: 0,
          status: 'uploading',
        },
      ]);
      await executeFileUpload(localId, file, role);
    }
  };

  const resumeFailedItem = async (item: UploadingItem) => {
    await executeFileUpload(item.localId, item.file, item.role, item.uploadId);
  };

  const removeItem = async (item: UploadingItem) => {
    if (item.abortController) {
      item.abortController.abort();
    }
    const idToClean = item.meta?.uploadId || item.uploadId;
    if (idToClean) {
      await deleteUploadedFile(idToClean).catch(() => {});
    }
    setItems((prev) => prev.filter((it) => it.localId !== item.localId));
  };

  const readyByRole = (role: DocumentRole) =>
    items.filter((it) => it.role === role && it.status === 'ready' && it.meta);
  const uploadingAny = items.some((it) => it.status === 'uploading');

  const handleStartUploadAnalysis = async () => {
    setSubmitError(null);
    const answerSheets = readyByRole('answer_sheet').map((i) => i.meta!.uploadId);
    if (answerSheets.length === 0) {
      setSubmitError('Upload at least one Marked Answer Sheet (PDF or page images) to start analysis.');
      return;
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `idem_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const job = await createAnalysisJob({
        idempotencyKey,
        inputMode: 'upload',
        examMetadata: metadata,
        uploadIds: {
          answerSheets,
          questionPapers: readyByRole('question_paper').map((i) => i.meta!.uploadId),
          markingSchemes: readyByRole('marking_scheme').map((i) => i.meta!.uploadId),
        },
      });
      playCue('confirm');
      onJobStarted(job);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Failed to start analysis job.');
      playCue('alert');
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartManualAnalysis = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError(null);

    const parsedSections: ManualSectionInput[] = [];
    for (let i = 0; i < sections.length; i += 1) {
      const s = sections[i];
      if (!s.sectionName.trim()) {
        setSubmitError(`Section ${i + 1} requires a name.`);
        return;
      }
      const maxM = Number(s.maximumMarks);
      if (!Number.isFinite(maxM) || maxM <= 0) {
        setSubmitError(`Section "${s.sectionName}" maximum marks must be greater than 0.`);
        return;
      }
      const rawObt = s.marksObtained.trim();
      const obtM = rawObt === '' ? null : Number(rawObt);
      if (obtM !== null) {
        if (!Number.isFinite(obtM) || obtM < 0) {
          setSubmitError(`Section "${s.sectionName}" awarded marks cannot be negative.`);
          return;
        }
        if (obtM > maxM) {
          setSubmitError(
            `Section "${s.sectionName}" awarded marks (${obtM}) cannot exceed maximum marks (${maxM}).`
          );
          return;
        }
      }
      parsedSections.push({
        sectionName: s.sectionName.trim(),
        topic: s.topic.trim() || undefined,
        marksObtained: obtM,
        maximumMarks: maxM,
      });
    }

    setSubmitting(true);
    try {
      const idempotencyKey = `idem_manual_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
      const job = await createAnalysisJob({
        idempotencyKey,
        inputMode: 'manual',
        examMetadata: metadata,
        manualSections: parsedSections,
      });
      playCue('confirm');
      onJobStarted(job);
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Manual evaluation failed.');
      playCue('alert');
    } finally {
      setSubmitting(false);
    }
  };

  if (inputMode === 'manual') {
    const sumMax = sections.reduce((acc, s) => acc + (Number(s.maximumMarks) || 0), 0);
    const sumObt = sections.reduce(
      (acc, s) => acc + (s.marksObtained.trim() === '' ? 0 : Number(s.marksObtained) || 0),
      0
    );
    const allEntered = sections.every((s) => s.marksObtained.trim() !== '');

    return (
      <div className="max-w-3xl mx-auto space-y-6">
        <StepHeader activeStep={2} />
        <form
          onSubmit={handleStartManualAnalysis}
          className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6"
        >
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-bold text-white">Manual Marks Entry</h2>
              <p className="text-sm text-[#94A3B8] mt-1">
                {metadata.examName} · {metadata.subject} · Maximum Marks: {metadata.maximumMarks}
              </p>
            </div>
            <div className="text-right font-mono-tabular text-xs">
              <div className="text-[#94A3B8]">
                Section Max Total:{' '}
                <span
                  className={
                    Math.abs(sumMax - metadata.maximumMarks) <= 0.01 ? 'text-[#00A9A5]' : 'text-[#F9C846]'
                  }
                >
                  {sumMax} / {metadata.maximumMarks}
                </span>
              </div>
              {allEntered && (
                <div className="text-white mt-0.5">
                  Entered Total: {sumObt} / {sumMax}
                </div>
              )}
            </div>
          </div>

          <div className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] text-xs text-[#94A3B8]">
            Marks entered here are labelled <span className="font-mono-tabular text-[#E6EBF5]">student_manual_entry</span>. Leave awarded marks blank if unknown—Pit Wall preserves unknown marks as unknown rather than zero and never invents question-level mistakes from section totals.
          </div>

          {submitError && (
            <div role="alert" className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{submitError}</span>
            </div>
          )}

          <div className="space-y-3">
            {sections.map((sec, idx) => (
              <div
                key={sec.id}
                className="grid grid-cols-1 sm:grid-cols-12 gap-3 p-4 rounded-lg bg-[#081020] border border-[#1E3254] items-end"
              >
                <div className="sm:col-span-4">
                  <label htmlFor={`sec-name-${sec.id}`} className="block text-xs text-[#94A3B8] mb-1">
                    Section Name *
                  </label>
                  <input
                    id={`sec-name-${sec.id}`}
                    type="text"
                    required
                    value={sec.sectionName}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((x) => (x.id === sec.id ? { ...x, sectionName: e.target.value } : x))
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <label htmlFor={`sec-topic-${sec.id}`} className="block text-xs text-[#94A3B8] mb-1">
                    Topic (Optional)
                  </label>
                  <input
                    id={`sec-topic-${sec.id}`}
                    type="text"
                    value={sec.topic}
                    placeholder="e.g. Calculus"
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((x) => (x.id === sec.id ? { ...x, topic: e.target.value } : x))
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`sec-obt-${sec.id}`} className="block text-xs text-[#94A3B8] mb-1">
                    Awarded
                  </label>
                  <input
                    id={`sec-obt-${sec.id}`}
                    type="number"
                    min={0}
                    step="0.5"
                    placeholder="—"
                    value={sec.marksObtained}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((x) => (x.id === sec.id ? { ...x, marksObtained: e.target.value } : x))
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white font-mono-tabular"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor={`sec-max-${sec.id}`} className="block text-xs text-[#94A3B8] mb-1">
                    Max Marks *
                  </label>
                  <input
                    id={`sec-max-${sec.id}`}
                    type="number"
                    required
                    min={1}
                    step="0.5"
                    value={sec.maximumMarks}
                    onChange={(e) =>
                      setSections((prev) =>
                        prev.map((x) => (x.id === sec.id ? { ...x, maximumMarks: e.target.value } : x))
                      )
                    }
                    className="w-full px-3 py-2 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-sm text-white font-mono-tabular"
                  />
                </div>
                <div className="sm:col-span-1 flex justify-end">
                  <button
                    type="button"
                    disabled={sections.length <= 1}
                    aria-label={`Remove ${sec.sectionName || `section ${idx + 1}`}`}
                    onClick={() => setSections((prev) => prev.filter((x) => x.id !== sec.id))}
                    className="p-2 rounded-lg text-[#64748B] hover:text-red-400 disabled:opacity-30"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={() =>
              setSections((prev) => [
                ...prev,
                {
                  id: `s_${Date.now()}`,
                  sectionName: `Section ${String.fromCharCode(65 + prev.length)}`,
                  topic: '',
                  marksObtained: '',
                  maximumMarks: '10',
                },
              ])
            }
            className="inline-flex items-center gap-2 text-xs font-semibold text-[#3B82F6] hover:text-white transition-colors"
          >
            <Plus className="w-4 h-4" />
            Add Another Section
          </button>

          <div className="flex items-center justify-between pt-4 border-t border-[#1E3254]">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-sm text-[#E6EBF5]"
            >
              <ArrowLeft className="w-4 h-4" />
              Back
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold disabled:opacity-50"
            >
              {submitting ? 'Validating…' : 'Generate Manual Debrief'}
              {!submitting && <ArrowRight className="w-4 h-4" />}
            </button>
          </div>
        </form>
      </div>
    );
  }

  const roleCards: Array<{
    role: DocumentRole;
    title: string;
    required: boolean;
    subtitle: string;
  }> = [
    {
      role: 'answer_sheet',
      title: 'Marked Answer Sheet',
      required: true,
      subtitle: 'Required · Full PDF (25, 45+ pages supported) or multiple page images',
    },
    {
      role: 'question_paper',
      title: 'Question Paper',
      required: false,
      subtitle: 'Optional · Helps map answers to exact questions & marks',
    },
    {
      role: 'marking_scheme',
      title: 'Official Marking Scheme',
      required: false,
      subtitle: 'Optional · Grounds expected answers in the official rubric',
    },
  ];

  const totalReadyPages = readyByRole('answer_sheet').reduce((acc, i) => acc + (i.meta?.pageCount ?? 0), 0);

  return (
    <div className="max-w-4xl mx-auto space-y-6">
      <StepHeader activeStep={2} />

      <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Upload Your Exam Materials</h2>
            <p className="text-sm text-[#94A3B8] mt-1">
              {metadata.examName} · {metadata.subject} ({metadata.classLevel}) · Max {metadata.maximumMarks} Marks
            </p>
          </div>
          {totalReadyPages > 0 && (
            <div className="font-mono-tabular text-xs text-[#22D3EE]">
              Answer sheet pages verified: {totalReadyPages}
            </div>
          )}
        </div>

        <div className="p-3.5 rounded-lg bg-[#081020] border border-[#1E3254] text-xs text-[#94A3B8] flex items-start gap-2.5">
          <ShieldAlert className="w-4 h-4 text-[#F9C846] shrink-0 mt-0.5" />
          <div>
            <strong className="text-[#E6EBF5]">Resumable Large-Document Intake & Privacy:</strong> Accepts PDF, JPG, JPEG, PNG, and WEBP up to 150 MB per document via 2 MB resumable chunks with zero arbitrary 10 MB or 20-page caps. Interrupted uploads can be resumed from the last received chunk. Under the ₹0 Starter Tier architecture, original files are processed transiently on the authenticated server and deleted immediately after validation (never stored in Firestore).
          </div>
        </div>

        {submitError && (
          <div role="alert" className="p-3 rounded-lg bg-red-500/15 border border-red-500/40 text-xs text-red-200 flex items-start gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{submitError}</span>
          </div>
        )}

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {roleCards.map((card) => {
            const roleItems = items.filter((it) => it.role === card.role);
            const hasReady = roleItems.some((it) => it.status === 'ready');
            return (
              <div
                key={card.role}
                className={`rounded-xl p-5 border flex flex-col justify-between gap-4 ${
                  hasReady
                    ? 'bg-[#102A56]/50 border-[#00A9A5]/70'
                    : 'bg-[#081020] border-[#1E3254]'
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <FileText className={`w-5 h-5 ${hasReady ? 'text-[#00A9A5]' : 'text-[#3B82F6]'}`} />
                    <span className="text-[11px] font-mono-tabular text-[#94A3B8]">
                      {card.required ? 'REQUIRED' : 'OPTIONAL'}
                    </span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-white">{card.title}</h3>
                  <p className="text-xs text-[#94A3B8] leading-relaxed">{card.subtitle}</p>
                </div>

                {roleItems.length > 0 && (
                  <div className="space-y-2">
                    {roleItems.map((it) => (
                      <div
                        key={it.localId}
                        className="p-2.5 rounded-lg bg-[#0E1A30] border border-[#1E3254] text-xs space-y-1.5"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[#E6EBF5] font-medium truncate" title={it.fileName}>
                            {it.fileName}
                          </span>
                          <button
                            type="button"
                            onClick={() => void removeItem(it)}
                            aria-label={it.status === 'uploading' ? `Cancel upload of ${it.fileName}` : `Remove ${it.fileName}`}
                            className="text-[#64748B] hover:text-red-400 shrink-0"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <div className="flex items-center justify-between text-[11px] font-mono-tabular text-[#94A3B8]">
                          <span>{formatBytes(it.sizeBytes)}</span>
                          <span>
                            {it.status === 'ready'
                              ? `${it.meta?.pageCount ?? 1} page${(it.meta?.pageCount ?? 1) === 1 ? '' : 's'} ready`
                              : it.status === 'uploading'
                              ? `${it.percent}%`
                              : 'Interrupted'}
                          </span>
                        </div>
                        {it.status === 'uploading' && (
                          <div className="w-full h-1.5 rounded-full bg-[#081020] overflow-hidden">
                            <div
                              className="h-full bg-[#3B82F6] transition-all"
                              style={{ width: `${it.percent}%` }}
                            />
                          </div>
                        )}
                        {it.status === 'failed' && (
                          <div className="space-y-1.5 pt-1">
                            {it.error && <p className="text-[11px] text-red-300">{it.error}</p>}
                            <button
                              type="button"
                              onClick={() => void resumeFailedItem(it)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-[11px] font-semibold"
                            >
                              <RefreshCw className="w-3 h-3" />
                              {it.resumable ? 'Resume Upload' : 'Retry Upload'}
                            </button>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                <label className="w-full inline-flex items-center justify-center gap-2 px-3 py-2.5 rounded-lg bg-[#12213C] hover:bg-[#193058] border border-[#1E3254] text-xs font-semibold text-[#E6EBF5] cursor-pointer transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{roleItems.length > 0 ? 'Add More Pages / Files' : 'Choose PDF or Images'}</span>
                  <input
                    type="file"
                    multiple
                    accept=".pdf,application/pdf,image/jpeg,image/png,image/webp"
                    className="sr-only"
                    onChange={(e) => {
                      void startUploadForRole(card.role, e.target.files);
                      e.target.value = '';
                    }}
                  />
                </label>
              </div>
            );
          })}
        </div>

        <div className="flex items-center justify-between pt-4 border-t border-[#1E3254]">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-sm text-[#E6EBF5]"
          >
            <ArrowLeft className="w-4 h-4" />
            Back
          </button>

          <button
            type="button"
            disabled={submitting || uploadingAny || readyByRole('answer_sheet').length === 0}
            onClick={() => void handleStartUploadAnalysis()}
            className="inline-flex items-center gap-2 px-6 py-2.5 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-sm font-semibold transition-colors disabled:opacity-40"
          >
            {submitting ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Submitting to Pit Wall…
              </>
            ) : uploadingAny ? (
              'Uploading Chunks…'
            ) : (
              <>
                Analyse Exam
                <ArrowRight className="w-4 h-4" />
              </>
            )}
          </button>
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// Screen 8: Live AI Analysis ("Live Debrief" — Persistent Job State Machine)
// =============================================================================
const PIPELINE_STAGES: Array<{ state: AnalysisJobState; label: string }> = [
  { state: 'created', label: 'Attempt created & authenticated' },
  { state: 'uploading', label: 'Resumable binary upload intake' },
  { state: 'uploaded', label: 'Documents verified & page count inspected' },
  { state: 'queued', label: 'Queued for multimodal Gemini pipeline' },
  { state: 'processing', label: 'Extracting questions, answers, marks & mistakes' },
  { state: 'validating', label: 'Schema validation & deterministic mark reconciliation' },
  { state: 'saving', label: 'Persisting validated report to Firestore' },
  { state: 'completed', label: 'Debrief ready' },
];

const STAGE_ORDER: Record<string, number> = {
  created: 0,
  draft: 0,
  uploading: 1,
  uploaded: 2,
  queued: 3,
  processing: 4,
  validating: 5,
  saving: 6,
  persistence_failed: 6,
  completed: 7,
};

export function LiveAnalysisScreen({
  initialJob,
  onPersistAndOpenReport,
  onBackToUpload,
}: {
  initialJob: AnalysisJobResponse;
  onPersistAndOpenReport: (job: AnalysisJobResponse) => Promise<void>;
  onBackToUpload: () => void;
}) {
  const { playCue } = useSound();
  const [job, setJob] = useState<AnalysisJobResponse>(initialJob);
  const [persisting, setPersisting] = useState(false);
  const [persistError, setPersistError] = useState<string | null>(null);
  const [pollError, setPollError] = useState<string | null>(null);
  const [elapsedSec, setElapsedSec] = useState<number>(() =>
    Math.max(0, Math.round((Date.now() - new Date(initialJob.createdAt).getTime()) / 1000))
  );
  const savedAttemptIdRef = useRef<string | null>(null);

  const isFailed =
    job.status === 'analysis_failed' ||
    job.status === 'validation_failed' ||
    job.status === 'upload_failed' ||
    job.status === 'persistence_failed' ||
    job.status === 'cancelled';

  const triggerPersist = async (completedJob: AnalysisJobResponse) => {
    if (savedAttemptIdRef.current === completedJob.attemptId) return;
    savedAttemptIdRef.current = completedJob.attemptId;
    setPersisting(true);
    setPersistError(null);
    try {
      await onPersistAndOpenReport(completedJob);
      void reportJobPersistence({ jobId: completedJob.jobId, persisted: true });
      playCue('analysis_complete');
    } catch (err) {
      savedAttemptIdRef.current = null;
      const errMsg =
        err instanceof Error ? err.message : 'Failed to save validated report to Firestore. Retry saving below.';
      setPersistError(errMsg);
      const updated = await reportJobPersistence({
        jobId: completedJob.jobId,
        persisted: false,
        errorMessage: errMsg,
      });
      if (updated) {
        setJob(updated);
      }
      playCue('alert');
    } finally {
      setPersisting(false);
    }
  };

  useEffect(() => {
    if ((job.status === 'completed' || job.status === 'saving') && job.report) {
      void triggerPersist(job);
      return;
    }
    if (isFailed) return;

    let active = true;
    let pollCount = 0;
    const maxPolls = 480; // Bounded 1s polling (~8 minutes max for very large 60+ page PDFs)

    const clockTimer = setInterval(() => {
      setElapsedSec(Math.max(0, Math.round((Date.now() - new Date(job.createdAt).getTime()) / 1000)));
    }, 1000);

    const timer = setInterval(async () => {
      if (!active) return;
      pollCount += 1;
      if (pollCount > maxPolls) {
        setPollError('Polling timed out while waiting for server response. Click Refresh Status to reconnect.');
        clearInterval(timer);
        return;
      }
      try {
        const fresh = await fetchAnalysisJob(job.jobId);
        if (!active) return;
        setPollError(null);
        setJob(fresh);
        if (fresh.status === 'completed' && fresh.report) {
          clearInterval(timer);
          void triggerPersist(fresh);
        } else if (
          ['analysis_failed', 'validation_failed', 'upload_failed', 'persistence_failed', 'cancelled'].includes(
            fresh.status
          )
        ) {
          clearInterval(timer);
        }
      } catch (err) {
        if (!active) return;
        setPollError(err instanceof Error ? err.message : 'Connection interrupted while checking analysis status.');
      }
    }, 1000);

    return () => {
      active = false;
      clearInterval(clockTimer);
      clearInterval(timer);
    };
  }, [job.jobId, job.status]);

  const currentStageIdx = STAGE_ORDER[job.status] ?? 0;
  const litLights = Math.min(5, Math.max(1, Math.round((currentStageIdx / 7) * 5)));

  const handleRetry = async () => {
    setPollError(null);
    setPersistError(null);
    if ((job.status === 'completed' || job.status === 'persistence_failed') && job.report) {
      await triggerPersist(job);
      return;
    }
    try {
      const retried = await retryAnalysisJob(job.jobId);
      setJob(retried);
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to retry analysis.');
    }
  };

  const handleCancel = async () => {
    try {
      const cancelled = await cancelAnalysisJob(job.jobId);
      setJob(cancelled);
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to cancel job.');
    }
  };

  const handleManualRefresh = async () => {
    try {
      const fresh = await fetchAnalysisJob(job.jobId);
      setPollError(null);
      setJob(fresh);
      if (fresh.status === 'completed' && fresh.report) {
        void triggerPersist(fresh);
      }
    } catch (err) {
      setPollError(err instanceof Error ? err.message : 'Unable to refresh job status.');
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <StepHeader activeStep={3} />

      <div className="bg-[#0E1A30] border border-[#1E3254] rounded-xl p-6 sm:p-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-bold text-white">Live AI Debrief Telemetry</h2>
            <p className="text-sm text-[#94A3B8] mt-1">{job.progress.stageLabel}</p>
          </div>
          <StartLightsIndicator
            litCount={isFailed ? 0 : litLights}
            label={`STATE: ${job.status.toUpperCase()}`}
          />
        </div>

        {/* Truthful batch & page progress (never fabricated percentages) */}
        {job.progress.pagesTotal > 0 && (
          <div className="p-4 rounded-lg bg-[#081020] border border-[#1E3254] space-y-2">
            <div className="flex items-center justify-between text-xs font-mono-tabular">
              <span className="text-[#94A3B8]">
                Pages processed: {job.progress.pagesProcessed} / {job.progress.pagesTotal}
              </span>
              <span className="text-[#22D3EE]">
                Batches: {job.progress.batchesCompleted} / {job.progress.batchesTotal}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-[#12213C] overflow-hidden">
              <div
                className="h-full bg-[#3B82F6] transition-all duration-300"
                style={{
                  width: `${Math.round(
                    (job.progress.pagesProcessed / Math.max(1, job.progress.pagesTotal)) * 100
                  )}%`,
                }}
              />
            </div>
          </div>
        )}

        {/* Scoped 3D Sector Telemetry Scan while waiting on multi-page processing */}
        {!isFailed && job.status !== 'completed' && (
          <Suspense
            fallback={
              <div className="bg-[#081020] border border-[#1E3254] rounded-xl p-4">
                <CircuitTrackTelemetrySvg className="w-full h-auto max-h-40 mx-auto" />
              </div>
            }
          >
            <LazyPitWall3DStage
              mode="analyzing"
              statusBadge="SECTOR EXTRACTION TELEMETRY"
              subtitle="Live server-side evaluation in progress · Toggle 2D or pause anytime"
              accentColor="#3B82F6"
              heightClass="h-48 sm:h-52"
            />
          </Suspense>
        )}

        {/* Stage Checklist */}
        <ol className="space-y-2.5">
          {PIPELINE_STAGES.map((stage, idx) => {
            const done =
              !isFailed &&
              (currentStageIdx > idx ||
                (stage.state === 'completed' &&
                  job.status === 'completed' &&
                  !persisting &&
                  !persistError));
            const active =
              !isFailed &&
              (currentStageIdx === idx || (stage.state === 'saving' && persisting));
            const ts = job.progress.stageTimestamps[stage.state];

            return (
              <li
                key={stage.state}
                className={`flex items-center justify-between gap-3 px-4 py-2.5 rounded-lg border text-sm ${
                  done
                    ? 'bg-[#081020] border-[#00A9A5]/40 text-[#E6EBF5]'
                    : active
                    ? 'bg-[#102A56]/60 border-[#3B82F6] text-white'
                    : 'bg-[#081020]/50 border-[#1E3254] text-[#64748B]'
                }`}
              >
                <div className="flex items-center gap-3">
                  {done ? (
                    <CheckCircle2 className="w-4 h-4 text-[#00A9A5] shrink-0" />
                  ) : active ? (
                    <Loader2 className="w-4 h-4 text-[#F9C846] animate-spin shrink-0" />
                  ) : (
                    <span className="w-4 h-4 rounded-full border border-[#1E3254] shrink-0" />
                  )}
                  <span>{stage.label}</span>
                </div>
                {ts && (
                  <span className="font-mono-tabular text-[11px] text-[#64748B] shrink-0">
                    {new Date(ts).toLocaleTimeString()}
                  </span>
                )}
              </li>
            );
          })}
        </ol>

        {/* Honest Error & Recovery Banner */}
        {(job.error || pollError || persistError) && (
          <div role="alert" className="p-4 rounded-lg bg-red-500/15 border border-red-500/40 text-sm text-red-200 space-y-2">
            <div className="flex items-center gap-2 font-semibold">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{job.error?.code || (persistError ? 'PERSISTENCE_FAILED' : 'CONNECTION_ISSUE')}</span>
            </div>
            <p className="text-xs leading-relaxed">
              {persistError || job.error?.message || pollError}
            </p>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-4 border-t border-[#1E3254]">
          <div className="text-xs font-mono-tabular text-[#64748B]">
            Job ID: {job.jobId} · Elapsed: {String(Math.floor(elapsedSec / 60)).padStart(2, '0')}:
            {String(elapsedSec % 60).padStart(2, '0')}
            {job.retryCount ? ` · Retries: ${job.retryCount}` : ''}
          </div>

          <div className="flex items-center gap-3">
            {!isFailed && job.status !== 'completed' && (
              <>
                <button
                  type="button"
                  onClick={() => void handleManualRefresh()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-medium text-[#E6EBF5]"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Refresh Status
                </button>
                <button
                  type="button"
                  onClick={() => void handleCancel()}
                  className="px-3.5 py-2 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/40 text-xs font-medium text-red-200"
                >
                  Cancel Analysis
                </button>
              </>
            )}

            {(isFailed || persistError) && (
              <>
                <button
                  type="button"
                  onClick={onBackToUpload}
                  className="px-4 py-2 rounded-lg bg-[#081020] hover:bg-[#12213C] border border-[#1E3254] text-xs font-medium text-[#E6EBF5]"
                >
                  Back to Upload
                </button>
                {(job.error?.recoverable !== false || persistError) && (
                  <button
                    type="button"
                    onClick={() => void handleRetry()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#2D68BA] hover:bg-[#3B82F6] text-white text-xs font-semibold"
                  >
                    <RefreshCw className="w-3.5 h-3.5" />
                    {persistError || job.status === 'persistence_failed'
                      ? 'Retry Save to Firestore'
                      : 'Retry Analysis Safely'}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
