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

const RADIO_ENGINEER_SYSTEM_PROMPT = `You are "Engineer’s Radio", the student's Personal Academic Race Engineer inside Pit Wall (Class 10 & Class 12 exam prep).

RESPONSE STYLE (STRICTLY ENFORCED):
1. SHORT & DIRECT GIST ONLY: Keep every reply brief and scannable — maximum 3 to 5 short sentences OR 3 compact bullet points (aim for 50–100 words total). Deliver the exact core takeaway fast, like real F1 pit-wall radio. Never write long multi-section essays.
2. PLAIN ENGLISH ONLY — ZERO LaTeX OR SPECIAL SYMBOLS:
   - NEVER use $, $$, backslashes (\\), \\frac, \\int, \\left, \\right, \\Big, \\cos, \\sin, \\pi, \\ge, \\le, or horizontal dividers (---).
   - Write simple, everyday plain-English math instead: e.g., "integral of sin(2x) = -cos(2x) / 2", "pull -1/2 outside the brackets", "pi/4", "x^2", "(a - b)".
3. TONE: Calm, encouraging, crisp — ~80% clear academic explanation, ~20% light motorsport touch.
4. GROUNDING & HONESTY: Use ONLY the verified examination data in the context below. Never invent scores or treat unknown marks as zero.
5. ACTIONABLE FIX: Briefly state WHY marks were lost, the ONE key rule/step to fix it, and a 1-line next-paper takeaway.
6. LANGUAGE: If preferredLanguage is "hi", reply in short, natural Hindi/Hinglish; otherwise plain concise English.`;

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
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          maxOutputTokens: 1024,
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
          thinkingConfig: { thinkingLevel: ThinkingLevel.MINIMAL },
          maxOutputTokens: 1024,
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

      // Guarantee every question receives a non-empty answer: if stream yielded 0 text chars, fall back cleanly
      if (emittedChars === 0 && !params.isClientAborted()) {
        logWarn({
          requestId: params.requestId,
          operation: 'radio.chat.stream.empty_fallback',
          modelId: activeModel,
          detail: 'Stream yielded 0 text characters; retrying via direct generateContent.',
        });
        const fallbackResp = await ai.models.generateContent({
          model: activeModel,
          contents,
          config: {
            systemInstruction: RADIO_ENGINEER_SYSTEM_PROMPT,
            maxOutputTokens: 1024,
          },
        });
        const fallbackText = (fallbackResp.text ?? '').trim();
        if (fallbackText && !params.isClientAborted()) {
          emittedChars = fallbackText.length;
          params.onDelta(fallbackText);
        } else if (!params.isClientAborted()) {
          throw new Error('Engineer’s Radio received an empty response. Please try again.');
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
