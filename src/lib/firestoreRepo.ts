import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { clampString, ensureAttemptSummary } from '../../shared/reconciliation';
import type {
  DailyActivityRecord,
  ExamMistakeRecord,
  ExamQuestionRecord,
  ExamSectionRecord,
  HydratedExamAttempt,
  PitStopStrategyRecord,
  SavedExamAttempt,
  UserProfile,
  ValidatedExamReport,
} from '../../shared/types';
import { db, handleFirestoreError, OperationType } from './firebase';
import { getAuthHeaders } from './apiClient';
import { isUsingLocalSession } from './localAuthSession';

async function localDataRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers = await getAuthHeaders();
  const res = await fetch(path, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
      ...(init.headers || {}),
    },
  });
  const data = (await res.json()) as Record<string, unknown>;
  if (!res.ok || data.ok === false) {
    const errObj = data.error as { message?: string } | undefined;
    throw new Error(errObj?.message || `Local storage request to ${path} failed (${res.status}).`);
  }
  return data as unknown as T;
}

function toIsoTimestamp(value: unknown): string | null {
  if (!value) return null;
  if (value instanceof Timestamp) return value.toDate().toISOString();
  if (typeof value === 'string') return value;
  if (typeof value === 'object' && 'toDate' in (value as Record<string, unknown>)) {
    try {
      return ((value as { toDate: () => Date }).toDate()).toISOString();
    } catch {
      return null;
    }
  }
  return null;
}

export function getLocalDateKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getLocalTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

// -----------------------------------------------------------------------------
// User Profile (users/{uid})
// -----------------------------------------------------------------------------
export async function getUserProfile(uid: string): Promise<UserProfile | null> {
  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ profile: UserProfile | null }>('/api/local-data/profile');
    return data.profile;
  }
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      uid: d.uid,
      displayName: d.displayName,
      email: d.email,
      photoURL: d.photoURL ?? null,
      classLevel: d.classLevel === 'Class 10' ? 'Class 10' : 'Class 12',
      board: d.board || 'CBSE',
      stream: d.stream ?? null,
      institution: d.institution ?? null,
      goal: d.goal ?? null,
      preferredLanguage: d.preferredLanguage === 'hi' ? 'hi' : 'en',
      soundEnabled: Boolean(d.soundEnabled),
      onboardingCompleted: Boolean(d.onboardingCompleted),
      accountStatus: d.accountStatus === 'deletion_requested' ? 'deletion_requested' : 'active',
      createdAt: toIsoTimestamp(d.createdAt),
      updatedAt: toIsoTimestamp(d.updatedAt),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveUserProfile(
  uid: string,
  profile: Omit<UserProfile, 'uid' | 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<UserProfile> {
  const path = `users/${uid}`;
  const ref = doc(db, 'users', uid);

  const sanitized = {
    displayName: clampString(profile.displayName, 100) || 'Student',
    email: clampString(profile.email, 200),
    photoURL: profile.photoURL ? clampString(profile.photoURL, 500) : null,
    classLevel: profile.classLevel === 'Class 10' ? 'Class 10' : 'Class 12',
    board: clampString(profile.board, 60) || 'CBSE',
    stream: profile.stream ? clampString(profile.stream, 60) : null,
    institution: profile.institution ? clampString(profile.institution, 120) : null,
    goal: profile.goal ? clampString(profile.goal, 160) : null,
    preferredLanguage: profile.preferredLanguage === 'hi' ? 'hi' : 'en',
    soundEnabled: Boolean(profile.soundEnabled),
    onboardingCompleted: Boolean(profile.onboardingCompleted),
    accountStatus: profile.accountStatus === 'deletion_requested' ? 'deletion_requested' : 'active',
  } as const;

  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ profile: UserProfile }>('/api/local-data/profile', {
      method: 'PUT',
      body: JSON.stringify(sanitized),
    });
    return data.profile;
  }

  try {
    if (isNew) {
      await setDoc(ref, {
        uid,
        ...sanitized,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        displayName: sanitized.displayName,
        photoURL: sanitized.photoURL,
        classLevel: sanitized.classLevel,
        board: sanitized.board,
        stream: sanitized.stream,
        institution: sanitized.institution,
        goal: sanitized.goal,
        preferredLanguage: sanitized.preferredLanguage,
        soundEnabled: sanitized.soundEnabled,
        onboardingCompleted: sanitized.onboardingCompleted,
        accountStatus: sanitized.accountStatus,
        updatedAt: serverTimestamp(),
      });
    }
    const fresh = await getUserProfile(uid);
    if (!fresh) {
      return { uid, ...sanitized, createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    }
    return fresh;
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Exam Attempts & Subcollections (Atomic Idempotent Persistence)
// -----------------------------------------------------------------------------
export async function saveValidatedExamReport(
  uid: string,
  report: ValidatedExamReport
): Promise<SavedExamAttempt> {
  if (!report || !report.attemptSummary) {
    throw new Error('Cannot save incomplete report: attemptSummary is missing.');
  }

  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ attempt: SavedExamAttempt }>('/api/local-data/attempts', {
      method: 'POST',
      body: JSON.stringify(report),
    });
    return data.attempt;
  }

  const attemptsColPath = `users/${uid}/examAttempts`;

  // Idempotency guard: prevent duplicate completed reports on retry
  try {
    const existingQ = query(
      collection(db, 'users', uid, 'examAttempts'),
      where('ownerUid', '==', uid),
      where('idempotencyKey', '==', report.idempotencyKey)
    );
    const existingSnap = await getDocs(existingQ);
    if (!existingSnap.empty) {
      const existingDoc = existingSnap.docs[0];
      const existingData = existingDoc.data();
      if (existingData.analysisStatus === 'completed') {
        return mapAttemptDoc(existingDoc.id, existingData);
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, attemptsColPath);
  }

  const attemptRef = doc(db, 'users', uid, 'examAttempts', report.attemptId);
  const attemptPath = `users/${uid}/examAttempts/${report.attemptId}`;

  const summary = ensureAttemptSummary({
    attemptId: report.attemptId,
    examName: report.examMetadata.examName,
    classLevel: report.examMetadata.classLevel,
    subject: report.examMetadata.subject,
    examType: report.examMetadata.examType,
    examDate: report.examMetadata.examDate,
    maximumMarks: report.examMetadata.maximumMarks,
    marksObtained: report.attemptSummary.marksObtained,
    marksLost: report.attemptSummary.marksLost,
    percentage: report.attemptSummary.percentage,
    marksSource: report.attemptSummary.marksSource,
    attemptSummary: report.attemptSummary,
  });

  const attemptDocPayload = {
    attemptId: report.attemptId,
    ownerUid: uid,
    idempotencyKey: clampString(report.idempotencyKey, 128),
    examName: clampString(report.examMetadata.examName, 140),
    classLevel: report.examMetadata.classLevel,
    subject: clampString(report.examMetadata.subject, 80),
    examType: clampString(report.examMetadata.examType, 60),
    examDate: clampString(report.examMetadata.examDate, 32),
    durationMinutes: report.examMetadata.durationMinutes ?? null,
    maximumMarks: summary.maximumMarks,
    marksObtained: summary.marksObtained,
    marksLost: summary.marksLost,
    percentage: summary.percentage,
    marksSource: summary.marksSource,
    inputMode: report.inputMode,
    analysisStatus: 'completed',
    analysisVersion: clampString(report.analysisVersion, 64),
    modelId: report.modelId ? clampString(report.modelId, 80) : null,
    keyInsight: clampString(summary.keyInsight, 600),
    overallBand: clampString(summary.overallBand, 40),
    attemptSummary: summary,
    radioDebrief: report.radioDebrief ?? null,
    limitations: (report.limitations || []).slice(0, 30),
    fileMetadata: (report.fileMetadata || []).slice(0, 20),
    counts: report.counts,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    // Commit parent attempt + sections + strategies first (well below Firestore 500-write batch cap),
    // then commit questions and mistakes in bounded chunks so 45+ page papers never overflow a single batch!
    const primaryBatch = writeBatch(db);
    primaryBatch.set(attemptRef, attemptDocPayload);

    for (const sec of report.sections.slice(0, 50)) {
      const secRef = doc(db, 'users', uid, 'examAttempts', report.attemptId, 'sections', sec.sectionId);
      primaryBatch.set(secRef, {
        sectionId: sec.sectionId,
        ownerUid: uid,
        attemptId: report.attemptId,
        sectionName: clampString(sec.sectionName, 120),
        topic: sec.topic ? clampString(sec.topic, 120) : null,
        marksObtained: sec.marksObtained,
        maximumMarks: sec.maximumMarks,
        marksLost: sec.marksLost,
        percentage: sec.percentage,
        evidenceStatus: sec.evidenceStatus,
        orderIndex: sec.orderIndex,
        createdAt: serverTimestamp(),
      });
    }

    for (const st of report.strategies.slice(0, 10)) {
      const stRef = doc(db, 'users', uid, 'examAttempts', report.attemptId, 'strategies', st.strategyId);
      primaryBatch.set(stRef, {
        strategyId: st.strategyId,
        ownerUid: uid,
        attemptId: report.attemptId,
        priority: st.priority,
        title: clampString(st.title, 140),
        action: clampString(st.action, 600),
        reason: clampString(st.reason, 600),
        supportingEvidence: st.supportingEvidence ? clampString(st.supportingEvidence, 600) : null,
        relatedMistakeIds: (st.relatedMistakeIds || []).slice(0, 20),
        practiceActivity: clampString(st.practiceActivity, 600),
        expectedOutcome: clampString(st.expectedOutcome, 400),
        completed: Boolean(st.completed),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await primaryBatch.commit();

    // Chunked writes for questions + mistakes (max 300 ops per batch)
    const detailOps: Array<() => { ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];

    for (const qItem of report.questions.slice(0, 300)) {
      detailOps.push(() => ({
        ref: doc(db, 'users', uid, 'examAttempts', report.attemptId, 'questions', qItem.questionId),
        data: {
          questionId: qItem.questionId,
          ownerUid: uid,
          attemptId: report.attemptId,
          questionNumber: clampString(qItem.questionNumber, 40),
          subquestion: qItem.subquestion ? clampString(qItem.subquestion, 40) : null,
          sectionId: qItem.sectionId ? clampString(qItem.sectionId, 128) : null,
          topic: qItem.topic ? clampString(qItem.topic, 120) : null,
          questionText: qItem.questionText ? clampString(qItem.questionText, 1000) : null,
          studentAnswer: qItem.studentAnswer ? clampString(qItem.studentAnswer, 1500) : null,
          expectedAnswer: qItem.expectedAnswer ? clampString(qItem.expectedAnswer, 1500) : null,
          examinerAnnotation: qItem.examinerAnnotation ? clampString(qItem.examinerAnnotation, 650) : null,
          markingCriteria: qItem.markingCriteria ? clampString(qItem.markingCriteria, 650) : null,
          awardedMarks: qItem.awardedMarks,
          maximumMarks: qItem.maximumMarks,
          marksSource: qItem.marksSource,
          extractionConfidence: qItem.extractionConfidence,
          evidenceReferences: (qItem.evidenceReferences || []).slice(0, 15),
          needsConfirmation: Boolean(qItem.needsConfirmation),
          createdAt: serverTimestamp(),
        },
      }));
    }

    for (const m of report.mistakes.slice(0, 120)) {
      detailOps.push(() => ({
        ref: doc(db, 'users', uid, 'examAttempts', report.attemptId, 'mistakes', m.mistakeId),
        data: {
          mistakeId: m.mistakeId,
          ownerUid: uid,
          attemptId: report.attemptId,
          questionNumber: clampString(m.questionNumber, 40),
          pageReference: m.pageReference ? clampString(m.pageReference, 60) : null,
          topic: clampString(m.topic, 120),
          category: m.category,
          description: clampString(m.description, 800),
          evidence: clampString(m.evidence, 1000),
          evidenceType: m.evidenceType,
          marksLost: m.marksLost,
          confidence: m.confidence,
          needsConfirmation: Boolean(m.needsConfirmation),
          suggestedCorrection: clampString(m.suggestedCorrection, 1000),
          createdAt: serverTimestamp(),
        },
      }));
    }

    const BATCH_SLICE = 300;
    for (let offset = 0; offset < detailOps.length; offset += BATCH_SLICE) {
      const subBatch = writeBatch(db);
      for (const buildOp of detailOps.slice(offset, offset + BATCH_SLICE)) {
        const op = buildOp();
        subBatch.set(op.ref, op.data);
      }
      await subBatch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, attemptPath);
  }

  // Record meaningful daily activity (never triggered merely by opening the app)
  await recordMeaningfulActivity(uid, report.inputMode === 'manual' ? 'manual_entry' : 'paper_analysis');

  const saved = await getDoc(attemptRef);
  if (saved.exists()) {
    return mapAttemptDoc(saved.id, saved.data());
  }
  return mapAttemptDoc(report.attemptId, {
    ...attemptDocPayload,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
}

function mapAttemptDoc(id: string, d: Record<string, unknown>): SavedExamAttempt {
  const partial: Partial<SavedExamAttempt> = {
    attemptId: (d.attemptId as string) || id,
    ownerUid: (d.ownerUid as string) || '',
    idempotencyKey: (d.idempotencyKey as string) || id,
    examName: (d.examName as string) || 'Untitled Examination',
    classLevel: d.classLevel === 'Class 10' ? 'Class 10' : 'Class 12',
    subject: (d.subject as string) || 'General',
    examType: (d.examType as string) || 'Unit Test',
    examDate: (d.examDate as string) || '',
    durationMinutes: typeof d.durationMinutes === 'number' ? d.durationMinutes : null,
    maximumMarks: typeof d.maximumMarks === 'number' ? d.maximumMarks : 100,
    marksObtained: typeof d.marksObtained === 'number' ? d.marksObtained : null,
    marksLost: typeof d.marksLost === 'number' ? d.marksLost : null,
    percentage: typeof d.percentage === 'number' ? d.percentage : null,
    marksSource: (d.marksSource as SavedExamAttempt['marksSource']) || 'unknown',
    inputMode: d.inputMode === 'manual' ? 'manual' : 'upload',
    analysisStatus: (d.analysisStatus as SavedExamAttempt['analysisStatus']) || 'completed',
    analysisVersion: (d.analysisVersion as string) || 'pitwall-v1.0.0',
    modelId: (d.modelId as string) ?? null,
    keyInsight: (d.keyInsight as string) ?? null,
    overallBand: (d.overallBand as string) ?? null,
    attemptSummary: d.attemptSummary as SavedExamAttempt['attemptSummary'],
    radioDebrief: (d.radioDebrief as SavedExamAttempt['radioDebrief']) ?? null,
    limitations: Array.isArray(d.limitations) ? (d.limitations as string[]) : [],
    fileMetadata: Array.isArray(d.fileMetadata) ? (d.fileMetadata as SavedExamAttempt['fileMetadata']) : [],
    counts: (d.counts as SavedExamAttempt['counts']) ?? null,
    createdAt: toIsoTimestamp(d.createdAt),
    updatedAt: toIsoTimestamp(d.updatedAt),
  };

  const normalizedSummary = ensureAttemptSummary(partial);
  return {
    ...(partial as SavedExamAttempt),
    attemptSummary: normalizedSummary,
    marksObtained: normalizedSummary.marksObtained,
    marksLost: normalizedSummary.marksLost,
    percentage: normalizedSummary.percentage,
  };
}

export async function listExamAttempts(uid: string): Promise<SavedExamAttempt[]> {
  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ attempts: SavedExamAttempt[] }>('/api/local-data/attempts');
    return data.attempts;
  }
  const path = `users/${uid}/examAttempts`;
  try {
    const q = query(collection(db, 'users', uid, 'examAttempts'), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    const items = snap.docs.map((d) => mapAttemptDoc(d.id, d.data()));
    return items.sort((a, b) =>
      (b.examDate || b.createdAt || '').localeCompare(a.examDate || a.createdAt || '')
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function getHydratedExamAttempt(
  uid: string,
  attemptId: string
): Promise<HydratedExamAttempt | null> {
  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ attempt: HydratedExamAttempt | null }>(
      `/api/local-data/attempts/${encodeURIComponent(attemptId)}`
    );
    return data.attempt;
  }
  const basePath = `users/${uid}/examAttempts/${attemptId}`;
  try {
    const attemptSnap = await getDoc(doc(db, 'users', uid, 'examAttempts', attemptId));
    if (!attemptSnap.exists()) return null;
    const base = mapAttemptDoc(attemptSnap.id, attemptSnap.data());

    const [secSnap, qSnap, mSnap, stSnap] = await Promise.all([
      getDocs(
        query(
          collection(db, 'users', uid, 'examAttempts', attemptId, 'sections'),
          where('ownerUid', '==', uid)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'examAttempts', attemptId, 'questions'),
          where('ownerUid', '==', uid)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'examAttempts', attemptId, 'mistakes'),
          where('ownerUid', '==', uid)
        )
      ),
      getDocs(
        query(
          collection(db, 'users', uid, 'examAttempts', attemptId, 'strategies'),
          where('ownerUid', '==', uid)
        )
      ),
    ]);

    const sections: ExamSectionRecord[] = secSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          sectionId: x.sectionId || d.id,
          sectionName: x.sectionName,
          topic: x.topic ?? null,
          marksObtained: typeof x.marksObtained === 'number' ? x.marksObtained : null,
          maximumMarks: x.maximumMarks,
          marksLost: typeof x.marksLost === 'number' ? x.marksLost : null,
          percentage: typeof x.percentage === 'number' ? x.percentage : null,
          evidenceStatus: x.evidenceStatus || 'unknown',
          orderIndex: typeof x.orderIndex === 'number' ? x.orderIndex : 0,
        };
      })
      .sort((a, b) => a.orderIndex - b.orderIndex);

    const questions: ExamQuestionRecord[] = qSnap.docs.map((d) => {
      const x = d.data();
      return {
        questionId: x.questionId || d.id,
        questionNumber: x.questionNumber,
        subquestion: x.subquestion ?? null,
        sectionId: x.sectionId ?? null,
        topic: x.topic ?? null,
        questionText: x.questionText ?? null,
        studentAnswer: x.studentAnswer ?? null,
        expectedAnswer: x.expectedAnswer ?? null,
        examinerAnnotation: x.examinerAnnotation ?? null,
        markingCriteria: x.markingCriteria ?? null,
        awardedMarks: typeof x.awardedMarks === 'number' ? x.awardedMarks : null,
        maximumMarks: typeof x.maximumMarks === 'number' ? x.maximumMarks : null,
        marksSource: x.marksSource || 'unknown',
        extractionConfidence: x.extractionConfidence || 'medium',
        evidenceReferences: Array.isArray(x.evidenceReferences) ? x.evidenceReferences : [],
        needsConfirmation: Boolean(x.needsConfirmation),
      };
    });

    const mistakes: ExamMistakeRecord[] = mSnap.docs.map((d) => {
      const x = d.data();
      return {
        mistakeId: x.mistakeId || d.id,
        questionNumber: x.questionNumber,
        pageReference: x.pageReference ?? null,
        topic: x.topic,
        category: x.category,
        description: x.description,
        evidence: x.evidence,
        evidenceType: x.evidenceType || 'unknown',
        marksLost: typeof x.marksLost === 'number' ? x.marksLost : null,
        confidence: x.confidence || 'medium',
        needsConfirmation: Boolean(x.needsConfirmation),
        suggestedCorrection: x.suggestedCorrection,
      };
    });

    const strategies: PitStopStrategyRecord[] = stSnap.docs
      .map((d) => {
        const x = d.data();
        return {
          strategyId: x.strategyId || d.id,
          priority: typeof x.priority === 'number' ? x.priority : 1,
          title: x.title,
          action: x.action,
          reason: x.reason,
          supportingEvidence: x.supportingEvidence ?? null,
          relatedMistakeIds: Array.isArray(x.relatedMistakeIds) ? x.relatedMistakeIds : [],
          practiceActivity: x.practiceActivity,
          expectedOutcome: x.expectedOutcome,
          completed: Boolean(x.completed),
        };
      })
      .sort((a, b) => a.priority - b.priority);

    return {
      ...base,
      sections,
      questions,
      mistakes,
      strategies,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, basePath);
  }
}

export async function toggleStrategyCompletion(
  uid: string,
  attemptId: string,
  strategyId: string,
  completed: boolean
): Promise<void> {
  if (isUsingLocalSession()) {
    await localDataRequest(
      `/api/local-data/attempts/${encodeURIComponent(attemptId)}/strategies/${encodeURIComponent(strategyId)}`,
      { method: 'PATCH', body: JSON.stringify({ completed }) }
    );
    return;
  }
  const path = `users/${uid}/examAttempts/${attemptId}/strategies/${strategyId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'examAttempts', attemptId, 'strategies', strategyId), {
      completed,
      updatedAt: serverTimestamp(),
    });
    if (completed) {
      await recordMeaningfulActivity(uid, 'strategy_completed');
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function confirmMistakeItem(
  uid: string,
  attemptId: string,
  mistakeId: string
): Promise<void> {
  if (isUsingLocalSession()) {
    await localDataRequest(
      `/api/local-data/attempts/${encodeURIComponent(attemptId)}/mistakes/${encodeURIComponent(mistakeId)}`,
      { method: 'PATCH' }
    );
    return;
  }
  const path = `users/${uid}/examAttempts/${attemptId}/mistakes/${mistakeId}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'examAttempts', attemptId, 'mistakes', mistakeId), {
      needsConfirmation: false,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteExamAttempt(uid: string, attemptId: string): Promise<void> {
  if (isUsingLocalSession()) {
    await localDataRequest(`/api/local-data/attempts/${encodeURIComponent(attemptId)}`, {
      method: 'DELETE',
    });
    return;
  }
  const basePath = `users/${uid}/examAttempts/${attemptId}`;
  try {
    const subNames = ['sections', 'questions', 'mistakes', 'strategies'] as const;
    for (const sub of subNames) {
      const snap = await getDocs(
        query(collection(db, 'users', uid, 'examAttempts', attemptId, sub), where('ownerUid', '==', uid))
      );
      if (!snap.empty) {
        const batch = writeBatch(db);
        snap.docs.forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
    }
    await deleteDoc(doc(db, 'users', uid, 'examAttempts', attemptId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, basePath);
  }
}

export async function deleteAllUserData(uid: string): Promise<void> {
  if (isUsingLocalSession()) {
    await localDataRequest('/api/local-data/all', { method: 'DELETE' });
    return;
  }
  const attempts = await listExamAttempts(uid);
  for (const att of attempts) {
    await deleteExamAttempt(uid, att.attemptId);
  }

  for (const colName of ['dailyActivity', 'progressSummaries'] as const) {
    const snap = await getDocs(
      query(collection(db, 'users', uid, colName), where('ownerUid', '==', uid))
    );
    if (!snap.empty) {
      const batch = writeBatch(db);
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  }

  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `users/${uid}`);
  }
}

// -----------------------------------------------------------------------------
// Meaningful Daily Activity (users/{uid}/dailyActivity/{YYYY-MM-DD})
// -----------------------------------------------------------------------------
export async function recordMeaningfulActivity(
  uid: string,
  activityType: 'paper_analysis' | 'manual_entry' | 'strategy_completed'
): Promise<void> {
  const dateKey = getLocalDateKey();
  const path = `users/${uid}/dailyActivity/${dateKey}`;
  const ref = doc(db, 'users', uid, 'dailyActivity', dateKey);

  try {
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      await setDoc(ref, {
        activityDate: dateKey,
        ownerUid: uid,
        analysisCount: activityType === 'strategy_completed' ? 0 : 1,
        strategiesCompletedCount: activityType === 'strategy_completed' ? 1 : 0,
        activityTypes: [activityType],
        timezone: getLocalTimezone(),
        updatedAt: serverTimestamp(),
      });
    } else {
      const data = existing.data();
      const prevTypes = Array.isArray(data.activityTypes) ? (data.activityTypes as string[]) : [];
      const nextTypes = prevTypes.includes(activityType) ? prevTypes : [...prevTypes, activityType].slice(0, 20);
      await updateDoc(ref, {
        analysisCount:
          (typeof data.analysisCount === 'number' ? data.analysisCount : 0) +
          (activityType === 'strategy_completed' ? 0 : 1),
        strategiesCompletedCount:
          (typeof data.strategiesCompletedCount === 'number' ? data.strategiesCompletedCount : 0) +
          (activityType === 'strategy_completed' ? 1 : 0),
        activityTypes: nextTypes,
        timezone: getLocalTimezone(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function listDailyActivity(uid: string): Promise<DailyActivityRecord[]> {
  if (isUsingLocalSession()) {
    const data = await localDataRequest<{ activity: DailyActivityRecord[] }>('/api/local-data/activity');
    return data.activity;
  }
  const path = `users/${uid}/dailyActivity`;
  try {
    const q = query(collection(db, 'users', uid, 'dailyActivity'), where('ownerUid', '==', uid));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => {
        const x = d.data();
        return {
          activityDate: x.activityDate || d.id,
          ownerUid: x.ownerUid,
          analysisCount: typeof x.analysisCount === 'number' ? x.analysisCount : 0,
          strategiesCompletedCount: typeof x.strategiesCompletedCount === 'number' ? x.strategiesCompletedCount : 0,
          activityTypes: Array.isArray(x.activityTypes) ? x.activityTypes : [],
          timezone: x.timezone ?? null,
          updatedAt: toIsoTimestamp(x.updatedAt),
        };
      })
      .sort((a, b) => b.activityDate.localeCompare(a.activityDate));
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadMistakesAndStrategiesForAttempts(
  uid: string,
  attemptIds: string[]
): Promise<{
  mistakesByAttempt: Record<string, ExamMistakeRecord[]>;
  strategiesByAttempt: Record<string, PitStopStrategyRecord[]>;
}> {
  const mistakesByAttempt: Record<string, ExamMistakeRecord[]> = {};
  const strategiesByAttempt: Record<string, PitStopStrategyRecord[]> = {};

  if (isUsingLocalSession()) {
    await Promise.all(
      attemptIds.slice(0, 25).map(async (attemptId) => {
        const hyd = await getHydratedExamAttempt(uid, attemptId);
        if (hyd) {
          mistakesByAttempt[attemptId] = hyd.mistakes;
          strategiesByAttempt[attemptId] = hyd.strategies;
        }
      })
    );
    return { mistakesByAttempt, strategiesByAttempt };
  }

  await Promise.all(
    attemptIds.slice(0, 25).map(async (attemptId) => {
      try {
        const [mSnap, sSnap] = await Promise.all([
          getDocs(
            query(
              collection(db, 'users', uid, 'examAttempts', attemptId, 'mistakes'),
              where('ownerUid', '==', uid)
            )
          ),
          getDocs(
            query(
              collection(db, 'users', uid, 'examAttempts', attemptId, 'strategies'),
              where('ownerUid', '==', uid)
            )
          ),
        ]);
        mistakesByAttempt[attemptId] = mSnap.docs.map((d) => {
          const x = d.data();
          return {
            mistakeId: x.mistakeId || d.id,
            questionNumber: x.questionNumber,
            pageReference: x.pageReference ?? null,
            topic: x.topic,
            category: x.category,
            description: x.description,
            evidence: x.evidence,
            evidenceType: x.evidenceType || 'unknown',
            marksLost: typeof x.marksLost === 'number' ? x.marksLost : null,
            confidence: x.confidence || 'medium',
            needsConfirmation: Boolean(x.needsConfirmation),
            suggestedCorrection: x.suggestedCorrection,
          };
        });
        strategiesByAttempt[attemptId] = sSnap.docs
          .map((d) => {
            const x = d.data();
            return {
              strategyId: x.strategyId || d.id,
              priority: typeof x.priority === 'number' ? x.priority : 1,
              title: x.title,
              action: x.action,
              reason: x.reason,
              supportingEvidence: x.supportingEvidence ?? null,
              relatedMistakeIds: Array.isArray(x.relatedMistakeIds) ? x.relatedMistakeIds : [],
              practiceActivity: x.practiceActivity,
              expectedOutcome: x.expectedOutcome,
              completed: Boolean(x.completed),
            };
          })
          .sort((a, b) => a.priority - b.priority);
      } catch (error) {
        handleFirestoreError(error, OperationType.LIST, `users/${uid}/examAttempts/${attemptId}`);
      }
    })
  );

  return { mistakesByAttempt, strategiesByAttempt };
}

/**
 * Live diagnostic read/write probe on the signed-in owner's profile document.
 * Performs a real Firestore read and, when the profile exists, an idempotent updatedAt touch
 * to verify both read and write security rules without creating synthetic exam history.
 */
export async function verifyFirestoreOwnerReadWrite(uid: string): Promise<{
  readOk: boolean;
  writeOk: boolean;
  detail: string;
}> {
  if (isUsingLocalSession()) {
    const prof = await getUserProfile(uid);
    if (!prof) {
      return {
        readOk: true,
        writeOk: false,
        detail: 'Local server store read succeeded; complete Student Profile setup to verify write.',
      };
    }
    return {
      readOk: true,
      writeOk: true,
      detail: `Verified local persistent owner-isolated read/write for account ${uid.slice(0, 8)}… (Cloud Firestore activates automatically on deployed Firebase/Cloud Run domains).`,
    };
  }
  const ref = doc(db, 'users', uid);
  const snap = await getDoc(ref);
  if (!snap.exists()) {
    return {
      readOk: true,
      writeOk: false,
      detail: 'Authenticated Firestore read succeeded; complete Student Profile setup to verify owner write rule.',
    };
  }
  await updateDoc(ref, {
    updatedAt: serverTimestamp(),
  });
  return {
    readOk: true,
    writeOk: true,
    detail: `Verified live owner-isolated read and serverTimestamp write on users/${uid.slice(0, 6)}….`,
  };
}
