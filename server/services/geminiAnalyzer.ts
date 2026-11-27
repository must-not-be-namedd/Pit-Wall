import fs from 'node:fs/promises';
import { MediaResolution, ThinkingLevel, Type } from '@google/genai';
import { z } from 'zod';
import {
  getGeminiClient,
  markModelUnavailableAndFallback,
  PITWALL_CONFIG,
  resolveRuntimeGeminiModel,
} from '../config/gemini';
import { logError, logInfo, logWarn } from '../utils/logger';
import {
  reconcileExamReport,
  type RawCandidateAnalysis,
} from '../../shared/reconciliation';
import type {
  ExamMetadata,
  MistakeCategory,
  UploadedFileMeta,
  ValidatedExamReport,
} from '../../shared/types';
import {
  extractPdfPageRangeFromFile,
  inspectPdfPageCount,
  planPdfPageBatches,
  splitPdfFileIntoPageBatches,
} from './pdfProcessor';
import type { UploadSession } from './uploadManager';

const MISTAKE_CATEGORIES: [MistakeCategory, ...MistakeCategory[]] = [
  'conceptual_misunderstanding',
  'incorrect_formula',
  'calculation_error',
  'incomplete_explanation',
  'missing_key_point',
  'incorrect_interpretation',
  'incorrect_unit',
  'diagram_labelling_issue',
  'presentation_working_step',
  'unanswered_question',
  'unclear_insufficient_evidence',
  'other',
];

const BatchExtractionZodSchema = z.object({
  observedTotalMarksObtained: z.number().nullable().optional(),
  observedMarksSource: z
    .enum(['examiner_visible', 'student_manual_entry', 'ai_estimate', 'mixed', 'unknown'])
    .optional(),
  sections: z
    .array(
      z.object({
        sectionName: z.string(),
        topic: z.string().nullable().optional(),
        marksObtained: z.number().nullable().optional(),
        maximumMarks: z.number().nullable().optional(),
        evidenceStatus: z.enum(['observed', 'inferred', 'student_manual_entry', 'partial', 'unknown']).optional(),
      })
    )
    .default([]),
  questions: z
    .array(
      z.object({
        questionNumber: z.string(),
        subquestion: z.string().nullable().optional(),
        sectionName: z.string().nullable().optional(),
        topic: z.string().nullable().optional(),
        questionText: z.string().nullable().optional(),
        studentAnswer: z.string().nullable().optional(),
        expectedAnswer: z.string().nullable().optional(),
        examinerAnnotation: z.string().nullable().optional(),
        markingCriteria: z.string().nullable().optional(),
        awardedMarks: z.number().nullable().optional(),
        maximumMarks: z.number().nullable().optional(),
        marksSource: z.enum(['examiner_visible', 'student_manual_entry', 'ai_estimate', 'unknown']).optional(),
        extractionConfidence: z.enum(['high', 'medium', 'low']).optional(),
        evidenceReferences: z.array(z.string()).default([]),
        needsConfirmation: z.boolean().optional(),
      })
    )
    .default([]),
  mistakes: z
    .array(
      z.object({
        questionNumber: z.string(),
        pageReference: z.string().nullable().optional(),
        topic: z.string().nullable().optional(),
        category: z.enum(MISTAKE_CATEGORIES),
        description: z.string(),
        evidence: z.string(),
        evidenceType: z.enum(['observed', 'inferred', 'unknown']).optional(),
        marksLost: z.number().nullable().optional(),
        confidence: z.enum(['high', 'medium', 'low']).optional(),
        needsConfirmation: z.boolean().optional(),
        suggestedCorrection: z.string(),
      })
    )
    .default([]),
  strategies: z
    .array(
      z.object({
        priority: z.number(),
        title: z.string(),
        action: z.string(),
        reason: z.string(),
        supportingEvidence: z.string().nullable().optional(),
        relatedMistakeIndices: z.array(z.number()).optional(),
        practiceActivity: z.string(),
        expectedOutcome: z.string(),
      })
    )
    .default([]),
  radioDebrief: z
    .object({
      language: z.enum(['en', 'hi']).optional(),
      summary: z.string().optional(),
      strengths: z.array(z.string()).optional(),
      focusAreas: z.array(z.string()).optional(),
    })
    .optional(),
  keyInsight: z.string().nullable().optional(),
  limitations: z.array(z.string()).default([]),
});

const GEMINI_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    observedTotalMarksObtained: { type: Type.NUMBER, nullable: true },
    observedMarksSource: {
      type: Type.STRING,
      enum: ['examiner_visible', 'ai_estimate', 'mixed', 'unknown'],
    },
    sections: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          sectionName: { type: Type.STRING },
          topic: { type: Type.STRING, nullable: true },
          marksObtained: { type: Type.NUMBER, nullable: true },
          maximumMarks: { type: Type.NUMBER, nullable: true },
          evidenceStatus: {
            type: Type.STRING,
            enum: ['observed', 'inferred', 'partial', 'unknown'],
          },
        },
        required: ['sectionName'],
      },
    },
    questions: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.STRING },
          subquestion: { type: Type.STRING, nullable: true },
          sectionName: { type: Type.STRING, nullable: true },
          topic: { type: Type.STRING, nullable: true },
          questionText: { type: Type.STRING, nullable: true },
          studentAnswer: { type: Type.STRING, nullable: true },
          expectedAnswer: { type: Type.STRING, nullable: true },
          examinerAnnotation: { type: Type.STRING, nullable: true },
          markingCriteria: { type: Type.STRING, nullable: true },
          awardedMarks: { type: Type.NUMBER, nullable: true },
          maximumMarks: { type: Type.NUMBER, nullable: true },
          marksSource: {
            type: Type.STRING,
            enum: ['examiner_visible', 'ai_estimate', 'unknown'],
          },
          extractionConfidence: {
            type: Type.STRING,
            enum: ['high', 'medium', 'low'],
          },
          evidenceReferences: {
            type: Type.ARRAY,
            items: { type: Type.STRING },
          },
          needsConfirmation: { type: Type.BOOLEAN },
        },
        required: ['questionNumber', 'marksSource', 'extractionConfidence', 'evidenceReferences'],
      },
    },
    mistakes: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          questionNumber: { type: Type.STRING },
          pageReference: { type: Type.STRING, nullable: true },
          topic: { type: Type.STRING, nullable: true },
          category: { type: Type.STRING, enum: MISTAKE_CATEGORIES },
          description: { type: Type.STRING },
          evidence: { type: Type.STRING },
          evidenceType: { type: Type.STRING, enum: ['observed', 'inferred', 'unknown'] },
          marksLost: { type: Type.NUMBER, nullable: true },
          confidence: { type: Type.STRING, enum: ['high', 'medium', 'low'] },
          needsConfirmation: { type: Type.BOOLEAN },
          suggestedCorrection: { type: Type.STRING },
        },
        required: [
          'questionNumber',
          'category',
          'description',
          'evidence',
          'evidenceType',
          'confidence',
          'needsConfirmation',
          'suggestedCorrection',
        ],
      },
    },
    strategies: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          priority: { type: Type.INTEGER },
          title: { type: Type.STRING },
          action: { type: Type.STRING },
          reason: { type: Type.STRING },
          supportingEvidence: { type: Type.STRING, nullable: true },
          relatedMistakeIndices: { type: Type.ARRAY, items: { type: Type.INTEGER } },
          practiceActivity: { type: Type.STRING },
          expectedOutcome: { type: Type.STRING },
        },
        required: ['priority', 'title', 'action', 'reason', 'practiceActivity', 'expectedOutcome'],
      },
    },
    radioDebrief: {
      type: Type.OBJECT,
      properties: {
        language: { type: Type.STRING, enum: ['en', 'hi'] },
        summary: { type: Type.STRING },
        strengths: { type: Type.ARRAY, items: { type: Type.STRING } },
        focusAreas: { type: Type.ARRAY, items: { type: Type.STRING } },
      },
      required: ['language', 'summary', 'strengths', 'focusAreas'],
    },
    keyInsight: { type: Type.STRING, nullable: true },
    limitations: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: ['sections', 'questions', 'mistakes', 'strategies', 'limitations'],
};

const SYSTEM_INSTRUCTION = `You are Pit Wall's evidence-based examination evaluation engine for Class 10 and Class 12 students.
You are an analysis assistant, NOT the official examiner of record.

STRICT NON-NEGOTIABLE RULES:
1. NEVER invent questions, subquestions, student answers, examiner marks, marking schemes, page numbers, or teacher red-pen annotations not genuinely visible in the provided document pages.
2. NEVER coerce unknown or unreadable marks to 0. If a mark is missing, cut off, or illegible, output null for awardedMarks/marksObtained and set marksSource="unknown" and needsConfirmation=true.
3. NEVER infer unanswered questions from missing or incomplete pages. Only classify a question as "unanswered_question" when the paper explicitly shows a blank answer space or teacher mark like "Not attempted" / "0 (blank)".
4. NEVER infer time-management issues unless explicit timing data is provided.
5. Distinguish observed examiner marks ("examiner_visible") from model estimates ("ai_estimate") and unknown values ("unknown"). Record visible red-pen teacher annotations, ticks, crosses, or margin notes in examinerAnnotation, and official rubric criteria (when a marking scheme is attached) in markingCriteria.
6. Every mistake MUST cite concrete evidence from the page (quote/observation + exact Page X reference), set evidenceType ("observed" | "inferred" | "unknown"), confidence ("high" | "medium" | "low"), needsConfirmation, and a clear suggestedCorrection. Provide marksLost ONLY when directly supported by evidence; otherwise null.
7. Generate 3 to 5 prioritised Pit-Stop Strategies grounded strictly in the observed mistakes, each with a measurable practiceActivity and expectedOutcome.
8. Keep the radioDebrief supportive, clear, academic, and free of shaming. If preferredLanguage is "hi", write radioDebrief.summary in clear Hinglish/Hindi while keeping structured academic terms crisp; otherwise use clear English.
9. Explicitly list all limitations (blurry handwriting, cropped margins, missing marking scheme, unverified cover total, etc.) in limitations[].
10. BE CONCISE FOR SPEED AND CLARITY: For questions answered with full marks and no errors, keep questionText, studentAnswer, and expectedAnswer brief (<=1 short sentence or null) while preserving exact questionNumber, marks, marksSource, and page references. Reserve rich detail, verbatim evidence quotes, and step-by-step corrections for mistakes, lost marks, and uncertain items.`;

export function classifyGeminiError(err: unknown): {
  code: string;
  message: string;
  recoverable: boolean;
} {
  const raw = err instanceof Error ? err.message : String(err);
  const lower = raw.toLowerCase();

  if (lower.includes('gemini_key_missing') || lower.includes('not configured on the server')) {
    return {
      code: 'GEMINI_KEY_MISSING',
      message:
        'GEMINI_API_KEY is not configured on the server. Add GEMINI_API_KEY in AI Studio Settings > Secrets or .env.local.',
      recoverable: true,
    };
  }
  if (lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota')) {
    return {
      code: 'GEMINI_QUOTA_EXHAUSTED',
      message:
        'Gemini API quota or rate limit reached. Wait a moment before retrying, or review your API key quota in AI Studio Settings > Secrets.',
      recoverable: true,
    };
  }
  if (lower.includes('403') || lower.includes('permission_denied') || lower.includes('api_key_invalid')) {
    return {
      code: 'GEMINI_AUTH_ERROR',
      message:
        'Gemini API rejected the server API key. Verify GEMINI_API_KEY in AI Studio Settings > Secrets.',
      recoverable: false,
    };
  }
  if (lower.includes('404') || lower.includes('not_found')) {
    return {
      code: 'GEMINI_MODEL_UNAVAILABLE',
      message: `Configured Gemini model (${PITWALL_CONFIG.geminiModel}) was unavailable on this project.`,
      recoverable: true,
    };
  }
  if (lower.includes('timeout') || lower.includes('503') || lower.includes('500') || lower.includes('fetch')) {
    return {
      code: 'GEMINI_TRANSIENT_FAILURE',
      message: 'Temporary Gemini service or network interruption. You can safely retry this analysis.',
      recoverable: true,
    };
  }
  return {
    code: 'GEMINI_ANALYSIS_ERROR',
    message: `Gemini analysis failed: ${raw.slice(0, 220)}`,
    recoverable: true,
  };
}

async function callGeminiWithRetry(params: {
  requestId: string;
  jobId: string;
  parts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }>;
  thinkingLevel?: ThinkingLevel;
  useMediaResolution?: boolean;
}): Promise<{ data: z.infer<typeof BatchExtractionZodSchema>; modelUsed: string }> {
  const ai = getGeminiClient();
  let lastError: unknown = null;
  let disableAdvancedConfig = false;

  for (let attempt = 0; attempt <= PITWALL_CONFIG.maxGeminiRetries + 1; attempt += 1) {
    const activeModel = PITWALL_CONFIG.geminiModel;
    const start = Date.now();
    try {
      const config: Record<string, unknown> = {
        systemInstruction: SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: GEMINI_RESPONSE_SCHEMA,
      };
      if (!disableAdvancedConfig) {
        config.thinkingConfig = {
          thinkingLevel: params.thinkingLevel ?? ThinkingLevel.LOW,
        };
        if (params.useMediaResolution !== false) {
          config.mediaResolution = MediaResolution.MEDIA_RESOLUTION_MEDIUM;
        }
      }

      const response = await ai.models.generateContent({
        model: activeModel,
        contents: { parts: params.parts },
        config,
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty response payload.');
      }

      const parsedJson = JSON.parse(rawText);
      const validated = BatchExtractionZodSchema.parse(parsedJson);

      logInfo({
        requestId: params.requestId,
        jobId: params.jobId,
        operation: 'gemini.generateContent',
        modelId: activeModel,
        durationMs: Date.now() - start,
        detail: `Extracted ${validated.questions.length} questions, ${validated.mistakes.length} mistakes`,
      });
      return { data: validated, modelUsed: activeModel };
    } catch (err) {
      lastError = err;
      const rawMsg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      // If a fallback model rejects thinkingConfig or mediaResolution, retry cleanly without those flags
      if (
        !disableAdvancedConfig &&
        (rawMsg.includes('thinking') || rawMsg.includes('media_resolution') || rawMsg.includes('invalid_argument'))
      ) {
        disableAdvancedConfig = true;
        continue;
      }

      const classified = classifyGeminiError(err);
      logWarn({
        requestId: params.requestId,
        jobId: params.jobId,
        operation: 'gemini.generateContent.retry',
        modelId: activeModel,
        durationMs: Date.now() - start,
        errorCode: classified.code,
        detail: `Attempt ${attempt + 1} failed: ${classified.message}`,
      });

      if (classified.code === 'GEMINI_MODEL_UNAVAILABLE') {
        const nextModel = markModelUnavailableAndFallback(activeModel);
        if (nextModel) {
          continue;
        }
        throw Object.assign(new Error(classified.message), { ...classified, recoverable: false });
      }

      if (!classified.recoverable || classified.code === 'GEMINI_QUOTA_EXHAUSTED') {
        throw Object.assign(new Error(classified.message), classified);
      }
      if (attempt < PITWALL_CONFIG.maxGeminiRetries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }

  const finalErr = classifyGeminiError(lastError);
  throw Object.assign(new Error(finalErr.message), finalErr);
}

interface LazyBatchDescriptor {
  label: string;
  startPage: number;
  endPage: number;
  totalPages: number;
  loadParts: () => Promise<Array<{ inlineData: { mimeType: string; data: string } }>>;
}

/**
 * Executes the complete multi-batch Gemini multimodal analysis over real uploaded PDFs and images,
 * loading each batch on-demand from disk (never buffering all batches as simultaneous base64 strings),
 * preserving exact original 1-based page ordering, and enforcing deterministic server-side reconciliation.
 */
export async function analyzeUploadedExamDocuments(params: {
  requestId: string;
  jobId: string;
  attemptId: string;
  idempotencyKey: string;
  examMetadata: ExamMetadata;
  answerSheets: UploadSession[];
  questionPapers: UploadSession[];
  markingSchemes: UploadSession[];
  isCancelled: () => boolean;
  onProgress: (update: {
    pagesTotal: number;
    pagesProcessed: number;
    batchesTotal: number;
    batchesCompleted: number;
    stageLabel: string;
  }) => void;
}): Promise<ValidatedExamReport> {
  const {
    requestId,
    jobId,
    attemptId,
    idempotencyKey,
    examMetadata,
    answerSheets,
    questionPapers,
    markingSchemes,
    isCancelled,
    onProgress,
  } = params;

  if (answerSheets.length === 0) {
    throw Object.assign(new Error('At least one marked answer sheet document is required.'), {
      code: 'MISSING_ANSWER_SHEET',
      recoverable: false,
    });
  }

  // Verify best accessible Gemini model before batch execution
  await resolveRuntimeGeminiModel();

  // Plan ordered batches lazily without loading whole documents as base64 in memory upfront
  const answerBatches: LazyBatchDescriptor[] = [];
  let runningPageCursor = 1;
  const pendingImageGroup: Array<{ filePath: string; mimeType: string; pageNumber: number }> = [];

  const flushImageGroup = () => {
    if (pendingImageGroup.length === 0) return;
    const groupSnapshot = [...pendingImageGroup];
    const startPage = groupSnapshot[0].pageNumber;
    const endPage = groupSnapshot[groupSnapshot.length - 1].pageNumber;
    answerBatches.push({
      label: `Answer Sheet Pages ${startPage}–${endPage}`,
      startPage,
      endPage,
      totalPages: 0,
      loadParts: async () => {
        const parts: Array<{ inlineData: { mimeType: string; data: string } }> = [];
        for (const item of groupSnapshot) {
          const bytes = await fs.readFile(item.filePath);
          parts.push({
            inlineData: { mimeType: item.mimeType, data: bytes.toString('base64') },
          });
        }
        return parts;
      },
    });
    pendingImageGroup.length = 0;
  };

  for (const sheet of answerSheets) {
    const mime = sheet.detectedMimeType || sheet.declaredMimeType;
    if (mime === 'application/pdf') {
      flushImageGroup();
      const docPages = sheet.pageCount > 0 ? sheet.pageCount : await inspectPdfPageCount(sheet.filePath);

      // Adaptive pages-per-batch: use up to 16 pages per batch while keeping each slice <= ~14 MB
      const bytesPerPage = sheet.totalSizeBytes / Math.max(1, docPages);
      const byteBoundedPages = Math.max(
        4,
        Math.floor(PITWALL_CONFIG.maxBatchPayloadBytes / Math.max(1, bytesPerPage))
      );
      const effectivePagesPerBatch = Math.min(PITWALL_CONFIG.pdfBatchPages, byteBoundedPages);

      // Zero-copy fast path: if the entire PDF fits comfortably inside 1 batch, send original bytes directly!
      if (docPages <= effectivePagesPerBatch && sheet.totalSizeBytes <= PITWALL_CONFIG.maxBatchPayloadBytes) {
        const globalStart = runningPageCursor;
        const globalEnd = runningPageCursor + docPages - 1;
        const filePath = sheet.filePath;
        answerBatches.push({
          label: `${sheet.fileName} (Pages ${globalStart}–${globalEnd})`,
          startPage: globalStart,
          endPage: globalEnd,
          totalPages: 0,
          loadParts: async () => {
            const rawBytes = await fs.readFile(filePath);
            return [
              {
                inlineData: {
                  mimeType: 'application/pdf',
                  data: rawBytes.toString('base64'),
                },
              },
            ];
          },
        });
      } else {
        const batchPlan = planPdfPageBatches(docPages, effectivePagesPerBatch);
        for (const pb of batchPlan) {
          const globalStart = runningPageCursor + pb.startPage - 1;
          const globalEnd = runningPageCursor + pb.endPage - 1;
          const filePath = sheet.filePath;
          const localStart = pb.startPage;
          const localEnd = pb.endPage;
          answerBatches.push({
            label: `${sheet.fileName} (Pages ${globalStart}–${globalEnd})`,
            startPage: globalStart,
            endPage: globalEnd,
            totalPages: 0,
            loadParts: async () => {
              const sliceBytes = await extractPdfPageRangeFromFile({
                filePath,
                startPage: localStart,
                endPage: localEnd,
              });
              return [
                {
                  inlineData: {
                    mimeType: 'application/pdf',
                    data: Buffer.from(sliceBytes).toString('base64'),
                  },
                },
              ];
            },
          });
        }
      }
      runningPageCursor += docPages;
    } else {
      pendingImageGroup.push({
        filePath: sheet.filePath,
        mimeType: mime,
        pageNumber: runningPageCursor,
      });
      runningPageCursor += 1;
      if (pendingImageGroup.length >= PITWALL_CONFIG.imageBatchCount) {
        flushImageGroup();
      }
    }
  }
  flushImageGroup();

  const totalAnswerPages = runningPageCursor - 1;
  for (const b of answerBatches) {
    b.totalPages = totalAnswerPages;
  }

  const mergedCandidate: RawCandidateAnalysis = {
    observedTotalMarksObtained: null,
    observedMarksSource: 'unknown',
    sections: [],
    questions: [],
    mistakes: [],
    strategies: [],
    limitations: [],
    keyInsight: null,
  };

  // Load optional reference docs (question paper & marking scheme) in bounded batches with explicit disclosure
  const referenceParts: Array<{ text: string } | { inlineData: { mimeType: string; data: string } }> = [];
  const loadReferenceDocs = async (docs: UploadSession[], roleLabel: string) => {
    for (const doc of docs) {
      const mime = doc.detectedMimeType || doc.declaredMimeType;
      if (mime === 'application/pdf') {
        const refBatches = await splitPdfFileIntoPageBatches({
          filePath: doc.filePath,
          role: doc.role,
          fileName: doc.fileName,
          pagesPerBatch: 12,
        });
        // Attach up to 36 pages (3 batches of 12) of optional reference doc per prompt and explicitly disclose if truncated
        const maxRefBatches = 3;
        const attached = refBatches.slice(0, maxRefBatches);
        for (const rb of attached) {
          referenceParts.push({
            text: `Optional ${roleLabel}: ${doc.fileName} (Pages ${rb.startPage}–${rb.endPage} of ${rb.totalDocumentPages})`,
          });
          referenceParts.push({
            inlineData: {
              mimeType: 'application/pdf',
              data: Buffer.from(rb.bytes).toString('base64'),
            },
          });
        }
        if (refBatches.length > maxRefBatches) {
          const lastIncludedPage = attached[attached.length - 1]?.endPage ?? 36;
          mergedCandidate.limitations!.push(
            `Optional ${roleLabel} "${doc.fileName}" has ${doc.pageCount} pages; Pages 1–${lastIncludedPage} were attached inline to remain within per-request payload limits.`
          );
        }
      } else {
        const bytes = await fs.readFile(doc.filePath);
        referenceParts.push({ text: `Optional ${roleLabel}: ${doc.fileName}` });
        referenceParts.push({
          inlineData: { mimeType: mime, data: bytes.toString('base64') },
        });
      }
    }
  };

  await loadReferenceDocs(questionPapers, 'Question Paper');
  await loadReferenceDocs(markingSchemes, 'Official Marking Scheme');

  if (questionPapers.length === 0) {
    mergedCandidate.limitations!.push(
      'No separate question paper was uploaded; question mapping is based solely on markings visible in the answer sheet.'
    );
  }
  if (markingSchemes.length === 0) {
    mergedCandidate.limitations!.push(
      'No official marking scheme was uploaded; expected answers are grounded academic guidance rather than an official board key.'
    );
  }

  let pagesProcessed = 0;
  let batchesCompleted = 0;
  let lastModelUsed = PITWALL_CONFIG.geminiModel;
  const orderedBatchOutputs: Array<z.infer<typeof BatchExtractionZodSchema> | null> = new Array(
    answerBatches.length
  ).fill(null);

  const concurrency = Math.min(PITWALL_CONFIG.batchConcurrency, answerBatches.length);
  onProgress({
    pagesTotal: totalAnswerPages,
    pagesProcessed: 0,
    batchesTotal: answerBatches.length,
    batchesCompleted: 0,
    stageLabel:
      answerBatches.length === 1
        ? `Analysing ${answerBatches[0].label} (1 fast batch · ${totalAnswerPages} page${totalAnswerPages === 1 ? '' : 's'})`
        : `Analysing ${totalAnswerPages} pages across ${answerBatches.length} parallel batches (${concurrency} workers)`,
  });

  // Bounded concurrent worker pool: processes up to `concurrency` batches in parallel
  // while storing outputs by original batch index so page order is strictly preserved!
  let nextBatchIndex = 0;
  const runWorker = async (): Promise<void> => {
    while (true) {
      if (isCancelled()) {
        throw Object.assign(new Error('Analysis cancelled by user.'), {
          code: 'CANCELLED',
          recoverable: false,
        });
      }
      const idx = nextBatchIndex;
      if (idx >= answerBatches.length) return;
      nextBatchIndex += 1;

      const batch = answerBatches[idx];
      const batchMediaParts = await batch.loadParts();

      const promptText = [
        `Exam Context:`,
        `- Exam Name: ${examMetadata.examName}`,
        `- Class: ${examMetadata.classLevel}`,
        `- Subject: ${examMetadata.subject}`,
        `- Exam Type: ${examMetadata.examType}`,
        `- Date: ${examMetadata.examDate}`,
        `- Maximum Marks: ${examMetadata.maximumMarks}`,
        `- Preferred Debrief Language: ${examMetadata.language === 'hi' ? 'Hindi (hi)' : 'English (en)'}`,
        `- Attached Optional Documents: ${
          [
            questionPapers.length > 0 ? `${questionPapers.length} Question Paper file(s)` : null,
            markingSchemes.length > 0 ? `${markingSchemes.length} Official Marking Scheme file(s)` : null,
          ]
            .filter(Boolean)
            .join(', ') || 'None (Answer sheet only)'
        }`,
        ``,
        `Current Answer Sheet Batch: Batch ${idx + 1} of ${answerBatches.length}, covering original Pages ${batch.startPage} to ${batch.endPage} out of ${batch.totalPages} total answer-sheet pages.`,
        `IMPORTANT: Cite original page numbers strictly within Page ${batch.startPage} to Page ${batch.endPage}. Extract visible questions, subquestions, red-pen examiner marks/annotations, section totals, and evidenced mistakes present in these pages. Keep full-marks answers brief; focus detailed evidence and corrections on mistakes and lost marks.`,
        answerBatches.length === 1
          ? `Because this is the complete paper, also provide 3–5 prioritised Pit-Stop Strategies, a concise keyInsight, and the radioDebrief.`
          : `Also note any visible cover-page total score if shown in these pages, candidate strategies for mistakes in this batch, and keyInsight/radioDebrief if this batch contains cover/summary marks.`,
      ].join('\n');

      const { data: batchResult, modelUsed } = await callGeminiWithRetry({
        requestId,
        jobId,
        parts: [{ text: promptText }, ...referenceParts, ...batchMediaParts],
        thinkingLevel: ThinkingLevel.LOW,
        useMediaResolution: true,
      });

      orderedBatchOutputs[idx] = batchResult;
      lastModelUsed = modelUsed;

      pagesProcessed += batch.endPage - batch.startPage + 1;
      batchesCompleted += 1;
      onProgress({
        pagesTotal: totalAnswerPages,
        pagesProcessed,
        batchesTotal: answerBatches.length,
        batchesCompleted,
        stageLabel:
          batchesCompleted < answerBatches.length
            ? `Completed ${batchesCompleted} of ${answerBatches.length} batches (${pagesProcessed}/${totalAnswerPages} pages)`
            : `All ${totalAnswerPages} pages extracted — reconciling debrief`,
      });
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));

  // Merge deterministically in exact 1-based original batch/page order
  for (let i = 0; i < orderedBatchOutputs.length; i += 1) {
    const batchResult = orderedBatchOutputs[i];
    if (!batchResult) continue;

    if (
      mergedCandidate.observedTotalMarksObtained === null &&
      typeof batchResult.observedTotalMarksObtained === 'number'
    ) {
      mergedCandidate.observedTotalMarksObtained = batchResult.observedTotalMarksObtained;
      mergedCandidate.observedMarksSource = batchResult.observedMarksSource ?? 'examiner_visible';
    }

    for (const sec of batchResult.sections) {
      const existing = mergedCandidate.sections!.find(
        (s) => s.sectionName.toLowerCase() === sec.sectionName.toLowerCase()
      );
      if (!existing) {
        mergedCandidate.sections!.push(sec);
      } else if (existing.marksObtained === null && sec.marksObtained !== null) {
        existing.marksObtained = sec.marksObtained;
        existing.evidenceStatus = sec.evidenceStatus ?? existing.evidenceStatus;
      }
    }

    mergedCandidate.questions!.push(...batchResult.questions);
    mergedCandidate.mistakes!.push(...batchResult.mistakes);
    mergedCandidate.strategies!.push(...batchResult.strategies);
    mergedCandidate.limitations!.push(...batchResult.limitations);

    if (!mergedCandidate.keyInsight && batchResult.keyInsight) {
      mergedCandidate.keyInsight = batchResult.keyInsight;
    }
    if (!mergedCandidate.radioDebrief && batchResult.radioDebrief?.summary) {
      mergedCandidate.radioDebrief = batchResult.radioDebrief;
    }
  }

  // Verify every single page was processed (never claim full analysis if incomplete)
  if (pagesProcessed !== totalAnswerPages) {
    throw Object.assign(
      new Error(`Incomplete batch coverage: processed ${pagesProcessed} of ${totalAnswerPages} pages.`),
      { code: 'INCOMPLETE_BATCH_COVERAGE', recoverable: true }
    );
  }

  // Only invoke a fast MINIMAL-thinking synthesis call on multi-batch docs if strategies/debrief actually need consolidation
  const needsMultiBatchSynthesis =
    answerBatches.length > 1 &&
    mergedCandidate.mistakes!.length > 0 &&
    ((mergedCandidate.strategies?.length ?? 0) < 3 ||
      (mergedCandidate.strategies?.length ?? 0) > 6 ||
      !mergedCandidate.radioDebrief?.summary);

  if (needsMultiBatchSynthesis) {
    try {
      const synthesisPrompt = [
        `Consolidate the multi-batch examination findings for ${examMetadata.examName} (${examMetadata.subject}, ${examMetadata.classLevel}, Max Marks ${examMetadata.maximumMarks}) into:`,
        `1. 3 to 5 prioritised Pit-Stop Strategies linked by index to the mistakes array below.`,
        `2. One concise keyInsight (max 2 sentences).`,
        `3. A supportive radioDebrief in ${examMetadata.language === 'hi' ? 'Hindi (hi)' : 'English (en)'}.`,
        `Do not invent new mistakes or marks. Base everything strictly on these verified extracted mistakes:`,
        JSON.stringify(
          mergedCandidate.mistakes!.slice(0, 25).map((m, idx) => ({
            index: idx,
            questionNumber: m.questionNumber,
            pageReference: m.pageReference,
            topic: m.topic,
            category: m.category,
            marksLost: m.marksLost,
            description: m.description,
          }))
        ),
      ].join('\n');

      const { data: consolidated, modelUsed } = await callGeminiWithRetry({
        requestId,
        jobId,
        parts: [{ text: synthesisPrompt }],
        thinkingLevel: ThinkingLevel.MINIMAL,
        useMediaResolution: false,
      });
      lastModelUsed = modelUsed;

      if (consolidated.strategies.length > 0) {
        mergedCandidate.strategies = consolidated.strategies;
      }
      if (consolidated.keyInsight) {
        mergedCandidate.keyInsight = consolidated.keyInsight;
      }
      if (consolidated.radioDebrief?.summary) {
        mergedCandidate.radioDebrief = consolidated.radioDebrief;
      }
    } catch (err) {
      logError({
        requestId,
        jobId,
        operation: 'gemini.consolidate.fallback',
        modelId: lastModelUsed,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Deduplicate strategies to 3-5 items
  const uniqueStrategies: NonNullable<RawCandidateAnalysis['strategies']> = [];
  const seenTitles = new Set<string>();
  for (const st of mergedCandidate.strategies ?? []) {
    const key = st.title.trim().toLowerCase();
    if (!seenTitles.has(key)) {
      seenTitles.add(key);
      uniqueStrategies.push({ ...st, priority: uniqueStrategies.length + 1 });
    }
    if (uniqueStrategies.length >= 5) break;
  }
  mergedCandidate.strategies = uniqueStrategies;

  const allFiles: UploadedFileMeta[] = [...answerSheets, ...questionPapers, ...markingSchemes].map(
    (s) => ({
      uploadId: s.uploadId,
      role: s.role,
      fileName: s.fileName,
      mimeType: s.detectedMimeType || s.declaredMimeType,
      sizeBytes: s.totalSizeBytes,
      pageCount: s.pageCount,
    })
  );

  // Deterministic server-side validation and mark reconciliation (never trust AI arithmetic!)
  return reconcileExamReport({
    attemptId,
    idempotencyKey,
    inputMode: 'upload',
    analysisVersion: PITWALL_CONFIG.analysisVersion,
    modelId: lastModelUsed,
    examMetadata,
    candidate: mergedCandidate,
    fileMetadata: allFiles,
    pagesProcessed,
    batchesProcessed: answerBatches.length,
  });
}
