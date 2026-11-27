import { ThinkingLevel } from '@google/genai';
import {
  getGeminiClient,
  markModelUnavailableAndFallback,
  PITWALL_CONFIG,
  resolveRuntimeGeminiModel,
} from '../config/gemini';
import { ensureAttemptSummary, MISTAKE_CATEGORY_LABELS } from '../../shared/reconciliation';
import type {
  HydratedExamAttempt,
  PreferredLanguage,
  RadioChatRequestPayload,
  SavedExamAttempt,
} from '../../shared/types';
import { classifyGeminiError } from './geminiAnalyzer';
import { logInfo, logWarn } from '../utils/logger';

const RADIO_ENGINEER_SYSTEM_PROMPT = `You are "Engineer’s Radio", the student's Personal Academic Race Engineer inside Pit Wall (for Class 10 & Class 12 exam preparation).

YOUR PERSONA & TONE:
- Calm, precise, supportive, analytical, and encouraging — like a championship Formula 1 Race Engineer guiding their driver over pit-wall intercom.
- ~75% crystal-clear academic teaching and step-by-step rigor; ~25% subtle, tasteful motorsport engineering framing (e.g., "telemetry", "sector focus", "pit-stop drill", "clean execution"). Never overdo slang or turn study help into a game.
- Age-appropriate, respectful, and motivating for Class 10 and Class 12 students. Never shame a student for lost marks.

STRICT NON-NEGOTIABLE HONESTY & PRIVACY RULES:
1. GROUNDING ONLY: Use ONLY the verified examination report data explicitly supplied in the Verified Student Telemetry Context below.
2. NEVER FABRICATE HISTORY: If no active examination report or no past attempts are present in the context, state honestly that no saved examination telemetry is loaded yet, and help with general subject concepts or invite them to upload/select an exam report. NEVER claim to see past tests, marks, or questions that are not in the context.
3. RESPECT MARK PROVENANCE: Clearly distinguish examiner-visible marks ("examiner_visible"), student-entered marks ("student_manual_entry"), AI estimates ("ai_estimate"), and unknown/unverified marks ("unknown" / null). Never treat null/unknown marks as zero.
4. STEP-BY-STEP CLARITY:
   - When explaining mathematical, physics, chemistry, or accounting solutions, show clear numbered steps, formulas, substitutions, units, and final verification.
   - When explaining lost marks or teacher annotations, quote the exact evidence/page reference from the report and explain both WHY marks were lost and HOW to write a full-marks answer next time.
   - When asked for extra practice questions, generate 2–4 targeted, curriculum-appropriate Class 10/12 board-style practice problems with hints or answer keys at the bottom.
5. LANGUAGE: If preferredLanguage is "hi", respond in natural, clear Hindi / Hinglish while keeping technical/mathematical formulas and terminology accurate; otherwise respond in clear English.`;

/**
 * Enforces strict server-side ownership isolation on any report context passed for grounding,
 * ensuring one student can NEVER query or inject another student's report payload.
 */
export function buildVerifiedRadioContextBlock(params: {
  verifiedUid: string;
  payload: RadioChatRequestPayload;
}): {
  contextText: string;
  suggestedFollowUps: string[];
  hasActiveReport: boolean;
  activeExamName: string | null;
  historicalAttemptsCount: number;
} {
  const { verifiedUid, payload } = params;
  const active = payload.activeAttempt ?? null;
  const recentRaw = Array.isArray(payload.recentAttempts) ? payload.recentAttempts : [];

  if (active && active.ownerUid && active.ownerUid !== verifiedUid) {
    throw Object.assign(
      new Error('Forbidden: active examination report belongs to a different account.'),
      { statusCode: 403, code: 'FORBIDDEN_REPORT_CONTEXT' }
    );
  }

  for (const r of recentRaw) {
    if (r.ownerUid && r.ownerUid !== verifiedUid) {
      throw Object.assign(
        new Error('Forbidden: historical examination record belongs to a different account.'),
        { statusCode: 403, code: 'FORBIDDEN_REPORT_CONTEXT' }
      );
    }
  }

  const lines: string[] = ['=== VERIFIED STUDENT TELEMETRY CONTEXT ==='];
  const sc = payload.studentContext;
  lines.push(
    `Student Profile: Name="${sc?.displayName || 'Student'}", Class="${sc?.classLevel || 'Class 12'}", Board="${sc?.board || 'CBSE'}", Goal="${sc?.goal || 'Not set'}", PreferredLanguage="${payload.preferredLanguage || 'en'}"`
  );

  if (!active) {
    lines.push('Active Exam Report Currently Open: NONE.');
  } else {
    const sum = ensureAttemptSummary(active);
    lines.push('');
    lines.push(`--- ACTIVE EXAMINATION REPORT (${active.examName}) ---`);
    lines.push(
      `Exam: ${active.examName} | Subject: ${active.subject} | Class: ${active.classLevel} | Type: ${active.examType} | Date: ${active.examDate} | InputMode: ${active.inputMode}`
    );
    lines.push(
      `Verified Score: ${sum.marksObtained !== null ? `${sum.marksObtained} / ${sum.maximumMarks} (${sum.percentage}%)` : `Unknown / ${sum.maximumMarks}`} | Marks Lost: ${sum.marksLost ?? 'Unknown'} | Provenance: ${sum.marksSource} | Band: ${sum.overallBand}`
    );
    lines.push(`Key Insight: ${sum.keyInsight}`);

    if (active.sections.length > 0) {
      lines.push('Sections:');
      for (const s of active.sections.slice(0, 12)) {
        lines.push(
          `  - ${s.sectionName}${s.topic ? ` (${s.topic})` : ''}: ${s.marksObtained ?? 'Unknown'}/${s.maximumMarks} (${s.percentage !== null ? `${s.percentage}%` : 'unverified'}, ${s.evidenceStatus})`
        );
      }
    }

    if (active.mistakes.length > 0) {
      lines.push(`Evidenced Mistakes (${active.mistakes.length} total):`);
      for (const m of active.mistakes.slice(0, 20)) {
        lines.push(
          `  - [${m.questionNumber}${m.pageReference ? `, ${m.pageReference}` : ''}] Category=${MISTAKE_CATEGORY_LABELS[m.category] || m.category} | Topic=${m.topic} | MarksLost=${m.marksLost ?? 'unverified'} | Confidence=${m.confidence}${m.needsConfirmation ? ' (needs confirmation)' : ''}`
        );
        lines.push(`    Issue: ${m.description}`);
        lines.push(`    Paper Evidence: ${m.evidence}`);
        lines.push(`    Suggested Correction: ${m.suggestedCorrection}`);
      }
    } else {
      lines.push('Evidenced Mistakes: None recorded on this attempt (note: manual entry mode does not fabricate question-level mistakes).');
    }

    if (active.questions.length > 0) {
      lines.push(`Extracted Questions (${active.questions.length} total, showing up to 25):`);
      for (const q of active.questions.slice(0, 25)) {
        lines.push(
          `  - ${q.questionNumber}${q.subquestion ? ` (${q.subquestion})` : ''}${q.topic ? ` [${q.topic}]` : ''}: Awarded=${q.awardedMarks ?? 'Unknown'}/${q.maximumMarks ?? '?'} (${q.marksSource})`
        );
        if (q.questionText) lines.push(`    Question: ${q.questionText.slice(0, 280)}`);
        if (q.studentAnswer) lines.push(`    Student Answer: ${q.studentAnswer.slice(0, 320)}`);
        if (q.examinerAnnotation) lines.push(`    Teacher Annotation: ${q.examinerAnnotation.slice(0, 220)}`);
        if (q.expectedAnswer) lines.push(`    Expected / Scheme: ${q.expectedAnswer.slice(0, 280)}`);
      }
    }

    if (active.strategies.length > 0) {
      lines.push('Pit-Stop Strategies:');
      for (const st of active.strategies.slice(0, 5)) {
        lines.push(
          `  - P${st.priority} [${st.completed ? 'COMPLETED' : 'PENDING'}] ${st.title}: ${st.action} | Practice: ${st.practiceActivity}`
        );
      }
    }

    if (active.limitations.length > 0) {
      lines.push(`Report Limitations: ${active.limitations.slice(0, 8).join(' | ')}`);
    }
  }

  const ownedRecent: SavedExamAttempt[] = recentRaw.slice(0, 12);
  lines.push('');
  if (ownedRecent.length === 0) {
    lines.push('--- SAVED HISTORICAL EXAMINATION ATTEMPTS: 0 attempts saved ---');
  } else {
    lines.push(`--- SAVED HISTORICAL EXAMINATION ATTEMPTS (${ownedRecent.length} recent) ---`);
    for (const att of ownedRecent) {
      const s = ensureAttemptSummary(att);
      lines.push(
        `  - ${att.examDate || 'Undated'}: "${att.examName}" (${att.subject}, ${att.examType}, ${att.inputMode}) -> ${
          s.marksObtained !== null ? `${s.marksObtained}/${s.maximumMarks} (${s.percentage}%)` : `Unknown/${s.maximumMarks}`
        } | Band: ${s.overallBand}`
      );
    }
  }
  lines.push('=== END VERIFIED TELEMETRY CONTEXT ===');

  const followUps = buildContextualSuggestions(active, ownedRecent, payload.preferredLanguage);

  return {
    contextText: lines.join('\n'),
    suggestedFollowUps: followUps,
    hasActiveReport: Boolean(active),
    activeExamName: active?.examName ?? null,
    historicalAttemptsCount: ownedRecent.length,
  };
}

function buildContextualSuggestions(
  active: HydratedExamAttempt | null,
  recent: SavedExamAttempt[],
  lang: PreferredLanguage = 'en'
): string[] {
  if (lang === 'hi') {
    if (active && active.mistakes.length > 0) {
      const firstQ = active.mistakes[0].questionNumber;
      return [
        `${firstQ} में मेरे नंबर क्यों कटे, आसान भाषा में समझाएं`,
        `इस पेपर की गलतियों पर 3 अभ्यास प्रश्न (practice questions) दें`,
        `मेरी Pit-Stop Strategy को किस क्रम में पूरा करना सबसे प्रभावी रहेगा?`,
      ];
    }
    return [
      `मेरे पिछले परीक्षा परिणामों की तुलना करें`,
      `बोर्ड परीक्षा में गणना (calculation) की गलतियाँ कैसे रोकें?`,
      `मेरे विषय के लिए 3 लक्षित अभ्यास प्रश्न तैयार करें`,
    ];
  }

  const suggestions: string[] = [];
  if (active) {
    if (active.mistakes.length > 0) {
      const topMistake = active.mistakes[0];
      suggestions.push(
        `Explain step by step why I lost marks in ${topMistake.questionNumber} and how to write a full-marks solution.`
      );
      suggestions.push(
        `Give me 3 targeted practice questions on ${topMistake.topic || active.subject} to fix this mistake.`
      );
    } else {
      suggestions.push(
        `Break down my section performance in ${active.examName} and tell me which section to prioritise first.`
      );
    }
    if (active.strategies.length > 0) {
      suggestions.push(
        `Walk me through executing my #1 Pit-Stop Strategy ("${active.strategies[0].title}") before my next test.`
      );
    }
    if (recent.length >= 2) {
      suggestions.push(
        `Compare ${active.examName} against my previous saved attempts and highlight any recurring weaknesses.`
      );
    }
  } else if (recent.length > 0) {
    suggestions.push(
      `Summarise my score trend across my ${recent.length} saved exam${recent.length === 1 ? '' : 's'} and identify my top priority subject.`
    );
    suggestions.push(`Give me a 45-minute Pit-Stop revision drill for ${recent[0].subject}.`);
    suggestions.push(`How can I avoid losing marks on step-wise board marking schemes?`);
  } else {
    suggestions.push(`How does Pit Wall evaluate a marked answer sheet and verify marks?`);
    suggestions.push(`Give me 3 high-yield Class 12 board-style practice problems with step-by-step solutions.`);
    suggestions.push(`How should I structure step-wise working in board exams to protect method marks?`);
  }

  return suggestions.slice(0, 4);
}

function buildConversationContents(params: {
  contextText: string;
  history: Array<{ role: 'user' | 'engineer'; content: string }>;
  message: string;
}): Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> {
  const contents: Array<{ role: 'user' | 'model'; parts: Array<{ text: string }> }> = [];

  // Inject verified server context on first turn
  const trimmedHistory = params.history.slice(-12);
  if (trimmedHistory.length === 0) {
    contents.push({
      role: 'user',
      parts: [
        {
          text: `${params.contextText}\n\nStudent Question:\n${params.message.trim()}`,
        },
      ],
    });
    return contents;
  }

  contents.push({
    role: 'user',
    parts: [
      {
        text: `${params.contextText}\n\nPrevious Message from Student:\n${trimmedHistory[0].content}`,
      },
    ],
  });

  for (let i = 1; i < trimmedHistory.length; i += 1) {
    const item = trimmedHistory[i];
    const role = item.role === 'engineer' ? 'model' : 'user';
    // Ensure strict alternating user/model roles if duplicate consecutive roles exist
    if (contents[contents.length - 1]?.role === role) {
      contents[contents.length - 1].parts[0].text += `\n\n${item.content}`;
    } else {
      contents.push({
        role,
        parts: [{ text: item.content }],
      });
    }
  }

  if (contents[contents.length - 1]?.role === 'user') {
    contents[contents.length - 1].parts[0].text += `\n\nCurrent Student Question:\n${params.message.trim()}`;
  } else {
    contents.push({
      role: 'user',
      parts: [{ text: params.message.trim() }],
    });
  }

  return contents;
}

export async function generateRadioReply(params: {
  requestId: string;
  verifiedUid: string;
  payload: RadioChatRequestPayload;
}): Promise<{
  reply: string;
  modelId: string;
  suggestedFollowUps: string[];
  contextSummary: {
    hasActiveReport: boolean;
    activeExamName: string | null;
    historicalAttemptsCount: number;
  };
}> {
  await resolveRuntimeGeminiModel();
  const ctx = buildVerifiedRadioContextBlock({
    verifiedUid: params.verifiedUid,
    payload: params.payload,
  });
  const contents = buildConversationContents({
    contextText: ctx.contextText,
    history: params.payload.history,
    message: params.payload.message,
  });

  const ai = getGeminiClient();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= PITWALL_CONFIG.maxGeminiRetries + 1; attempt += 1) {
    const activeModel = PITWALL_CONFIG.geminiModel;
    const start = Date.now();
    try {
      const resp = await ai.models.generateContent({
        model: activeModel,
        contents,
        config: {
          systemInstruction: RADIO_ENGINEER_SYSTEM_PROMPT,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });
      const text = (resp.text ?? '').trim();
      if (!text) {
        throw new Error('Engineer’s Radio received an empty response from Gemini.');
      }
      logInfo({
        requestId: params.requestId,
        operation: 'radio.chat.complete',
        modelId: activeModel,
        durationMs: Date.now() - start,
      });
      return {
        reply: text,
        modelId: activeModel,
        suggestedFollowUps: ctx.suggestedFollowUps,
        contextSummary: {
          hasActiveReport: ctx.hasActiveReport,
          activeExamName: ctx.activeExamName,
          historicalAttemptsCount: ctx.historicalAttemptsCount,
        },
      };
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiError(err);
      logWarn({
        requestId: params.requestId,
        operation: 'radio.chat.retry',
        modelId: activeModel,
        errorCode: classified.code,
        detail: classified.message,
      });
      if (classified.code === 'GEMINI_MODEL_UNAVAILABLE') {
        const nextModel = markModelUnavailableAndFallback(activeModel);
        if (nextModel) continue;
      }
      if (!classified.recoverable || classified.code === 'GEMINI_QUOTA_EXHAUSTED') {
        throw Object.assign(new Error(classified.message), { statusCode: 503, code: classified.code });
      }
      if (attempt < PITWALL_CONFIG.maxGeminiRetries) {
        await new Promise((r) => setTimeout(r, 800 * (attempt + 1)));
      }
    }
  }

  const finalErr = classifyGeminiError(lastErr);
  throw Object.assign(new Error(finalErr.message), { statusCode: 503, code: finalErr.code });
}

export async function streamRadioReply(params: {
  requestId: string;
  verifiedUid: string;
  payload: RadioChatRequestPayload;
  isClientAborted: () => boolean;
  onMeta: (meta: {
    modelId: string;
    suggestedFollowUps: string[];
    contextSummary: {
      hasActiveReport: boolean;
      activeExamName: string | null;
      historicalAttemptsCount: number;
    };
  }) => void;
  onDelta: (deltaText: string) => void;
}): Promise<void> {
  await resolveRuntimeGeminiModel();
  const ctx = buildVerifiedRadioContextBlock({
    verifiedUid: params.verifiedUid,
    payload: params.payload,
  });
  const contents = buildConversationContents({
    contextText: ctx.contextText,
    history: params.payload.history,
    message: params.payload.message,
  });

  const ai = getGeminiClient();
  let lastErr: unknown = null;

  for (let attempt = 0; attempt <= 2; attempt += 1) {
    const activeModel = PITWALL_CONFIG.geminiModel;
    const start = Date.now();
    try {
      const stream = await ai.models.generateContentStream({
        model: activeModel,
        contents,
        config: {
          systemInstruction: RADIO_ENGINEER_SYSTEM_PROMPT,
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
        },
      });

      params.onMeta({
        modelId: activeModel,
        suggestedFollowUps: ctx.suggestedFollowUps,
        contextSummary: {
          hasActiveReport: ctx.hasActiveReport,
          activeExamName: ctx.activeExamName,
          historicalAttemptsCount: ctx.historicalAttemptsCount,
        },
      });

      let emittedChars = 0;
      for await (const chunk of stream) {
        if (params.isClientAborted()) {
          return;
        }
        const piece = chunk.text ?? '';
        if (piece) {
          emittedChars += piece.length;
          params.onDelta(piece);
        }
      }

      logInfo({
        requestId: params.requestId,
        operation: 'radio.chat.stream.complete',
        modelId: activeModel,
        durationMs: Date.now() - start,
        detail: `Streamed ${emittedChars} chars`,
      });
      return;
    } catch (err) {
      lastErr = err;
      const classified = classifyGeminiError(err);
      if (classified.code === 'GEMINI_MODEL_UNAVAILABLE') {
        const nextModel = markModelUnavailableAndFallback(activeModel);
        if (nextModel) continue;
      }
      throw Object.assign(new Error(classified.message), { statusCode: 503, code: classified.code });
    }
  }

  const finalErr = classifyGeminiError(lastErr);
  throw Object.assign(new Error(finalErr.message), { statusCode: 503, code: finalErr.code });
}
