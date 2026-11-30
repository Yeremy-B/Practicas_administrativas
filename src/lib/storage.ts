import {
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
} from 'firebase/firestore';
import type { User } from 'firebase/auth';
import type { AttemptRecord, LocalProgressState, ModuleId } from '../types';
import { db, handleFirestoreError, OperationType } from './firebase';

const STORAGE_KEY = 'practica_administrativa_v1_progress';
export const INITIAL_UNLOCKED_LEVELS = ['C1', 'E1', 'W0'];

export function getDefaultProgress(): LocalProgressState {
  return {
    unlockedLevels: [...INITIAL_UNLOCKED_LEVELS],
    completedLevels: [],
    attempts: [],
    failedCriterionCounts: {},
  };
}

export function loadLocalProgress(): LocalProgressState {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return getDefaultProgress();
    const parsed = JSON.parse(raw) as Partial<LocalProgressState>;
    const unlocked = Array.from(
      new Set([...INITIAL_UNLOCKED_LEVELS, ...(parsed.unlockedLevels ?? [])])
    ).slice(0, 40);
    const completed = Array.from(new Set(parsed.completedLevels ?? [])).slice(0, 40);
    return {
      unlockedLevels: unlocked,
      completedLevels: completed,
      attempts: Array.isArray(parsed.attempts) ? parsed.attempts.slice(0, 200) : [],
      failedCriterionCounts: parsed.failedCriterionCounts ?? {},
    };
  } catch {
    return getDefaultProgress();
  }
}

export function saveLocalProgress(state: LocalProgressState): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Graceful fallback if localStorage quota is full or blocked
  }
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';
}

function sanitizeDisplayName(user: User): string {
  const name = (user.displayName || user.email?.split('@')[0] || 'Estudiante').trim();
  return name.slice(0, 120) || 'Estudiante';
}

/**
 * Loads user progress from Firestore, creating the parent /users/{uid} doc if absent
 * and merging any unlocked/completed levels earned locally before sign-in.
 */
export async function syncProgressFromFirestore(
  user: User,
  localState: LocalProgressState
): Promise<LocalProgressState> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let unlocked = Array.from(new Set([...INITIAL_UNLOCKED_LEVELS, ...localState.unlockedLevels])).slice(0, 40);
  let completed = Array.from(new Set(localState.completedLevels)).slice(0, 40);

  let docSnap;
  try {
    docSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (docSnap.exists()) {
    const data = docSnap.data();
    const remoteUnlocked = Array.isArray(data.unlockedLevels) ? (data.unlockedLevels as string[]) : [];
    const remoteCompleted = Array.isArray(data.completedLevels) ? (data.completedLevels as string[]) : [];
    unlocked = Array.from(new Set([...INITIAL_UNLOCKED_LEVELS, ...remoteUnlocked, ...unlocked])).slice(0, 40);
    completed = Array.from(new Set([...remoteCompleted, ...completed])).slice(0, 40);

    // If local had newer unlocks, push merged progress to Firestore
    if (unlocked.length !== remoteUnlocked.length || completed.length !== remoteCompleted.length) {
      try {
        await updateDoc(userRef, {
          unlockedLevels: unlocked,
          completedLevels: completed,
          updatedAt: serverTimestamp(),
        });
      } catch (error) {
        handleFirestoreError(error, OperationType.UPDATE, userPath);
      }
    }
  } else {
    // Create parent progress document first (required by Master Gate for attempts)
    try {
      await setDoc(userRef, {
        userId: user.uid,
        displayName: sanitizeDisplayName(user),
        unlockedLevels: unlocked,
        completedLevels: completed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  }

  // Query attempts subcollection with strict userId filter matching security rules
  const attemptsPath = `users/${user.uid}/attempts`;
  const attemptsRef = collection(db, 'users', user.uid, 'attempts');
  let remoteAttempts: AttemptRecord[] = [];
  try {
    const q = query(
      attemptsRef,
      where('userId', '==', user.uid),
      orderBy('createdAt', 'desc')
    );
    const snap = await getDocs(q);
    remoteAttempts = snap.docs.map((d) => {
      const data = d.data();
      const ts = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : new Date().toISOString();
      return {
        id: d.id,
        activityId: String(data.activityId || ''),
        activityTitle: String(data.activityTitle || ''),
        module: (data.module as ModuleId) || 'contabilidad',
        attemptNumber: Number(data.attemptNumber || 1),
        score: Number(data.score || 0),
        approved: Boolean(data.approved),
        feedback: String(data.feedback || ''),
        failedCriteriaCount: Number(data.failedCriteriaCount || 0),
        createdAtIso: ts,
      };
    });
  } catch (error) {
    // Fallback query without composite orderBy if index is still warming up
    try {
      const simpleQ = query(attemptsRef, where('userId', '==', user.uid));
      const snap = await getDocs(simpleQ);
      remoteAttempts = snap.docs
        .map((d) => {
          const data = d.data();
          const ts = data.createdAt instanceof Timestamp ? data.createdAt.toDate().toISOString() : new Date().toISOString();
          return {
            id: d.id,
            activityId: String(data.activityId || ''),
            activityTitle: String(data.activityTitle || ''),
            module: (data.module as ModuleId) || 'contabilidad',
            attemptNumber: Number(data.attemptNumber || 1),
            score: Number(data.score || 0),
            approved: Boolean(data.approved),
            feedback: String(data.feedback || ''),
            failedCriteriaCount: Number(data.failedCriteriaCount || 0),
            createdAtIso: ts,
          };
        })
        .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));
    } catch (innerError) {
      handleFirestoreError(innerError, OperationType.LIST, attemptsPath);
    }
  }

  // Merge remote & local attempts by ID
  const seen = new Set<string>();
  const mergedAttempts: AttemptRecord[] = [];
  for (const att of [...remoteAttempts, ...localState.attempts]) {
    if (!seen.has(att.id)) {
      seen.add(att.id);
      mergedAttempts.push(att);
    }
  }
  mergedAttempts.sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso));

  const merged: LocalProgressState = {
    unlockedLevels: unlocked,
    completedLevels: completed,
    attempts: mergedAttempts.slice(0, 200),
    failedCriterionCounts: localState.failedCriterionCounts,
  };
  saveLocalProgress(merged);
  return merged;
}

/**
 * Persists a newly evaluated attempt and updated unlocked/completed levels to Firestore.
 */
export async function persistAttemptToFirestore(
  user: User,
  attempt: AttemptRecord,
  unlockedLevels: string[],
  completedLevels: string[]
): Promise<void> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  const boundedUnlocked = Array.from(new Set([...INITIAL_UNLOCKED_LEVELS, ...unlockedLevels])).slice(0, 40);
  const boundedCompleted = Array.from(new Set(completedLevels)).slice(0, 40);

  // Ensure parent user document exists first (Master Gate)
  let existsParent = false;
  try {
    const snap = await getDoc(userRef);
    existsParent = snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (!existsParent) {
    try {
      await setDoc(userRef, {
        userId: user.uid,
        displayName: sanitizeDisplayName(user),
        unlockedLevels: boundedUnlocked,
        completedLevels: boundedCompleted,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    try {
      await updateDoc(userRef, {
        unlockedLevels: boundedUnlocked,
        completedLevels: boundedCompleted,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  // Create immutable attempt record matching exact blueprint schema bounds
  const safeAttemptId = sanitizeId(attempt.id);
  const attemptPath = `users/${user.uid}/attempts/${safeAttemptId}`;
  const attemptRef = doc(db, 'users', user.uid, 'attempts', safeAttemptId);

  const clampedScore = Math.max(0, Math.min(100, Math.round(attempt.score)));
  const approvedStrict = Boolean(attempt.approved && clampedScore === 100);

  try {
    await setDoc(attemptRef, {
      userId: user.uid,
      activityId: sanitizeId(attempt.activityId),
      activityTitle: (attempt.activityTitle || 'Actividad').slice(0, 180),
      module: attempt.module,
      attemptNumber: Math.max(1, Math.min(500, Math.round(attempt.attemptNumber))),
      score: clampedScore,
      approved: approvedStrict,
      feedback: (attempt.feedback || '').slice(0, 1200),
      failedCriteriaCount: Math.max(0, Math.min(20, Math.round(attempt.failedCriteriaCount))),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, attemptPath);
  }
}
