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

const LEGACY_STORAGE_KEY = 'practica_administrativa_v1_progress';
const ANON_STORAGE_KEY = 'practica_administrativa_v1_progress_anon';
const USER_STORAGE_PREFIX = 'practica_administrativa_v1_progress_';

export const INITIAL_UNLOCKED_LEVELS = ['C1', 'E1', 'W0'];

const VALID_LEVEL_IDS = new Set([
  'C1', 'C2', 'C3', 'C4',
  'E1', 'E2', 'E3', 'E4', 'E5', 'E6', 'E7', 'E8', 'E9', 'E10',
  'W0', 'W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7', 'W8', 'W9',
]);

function getStorageKey(uid?: string | null): string {
  return uid ? `${USER_STORAGE_PREFIX}${uid}` : ANON_STORAGE_KEY;
}

function sanitizeLevelList(levels: unknown, includeInitial: boolean): string[] {
  const input = Array.isArray(levels) ? levels : [];
  const base = includeInitial ? INITIAL_UNLOCKED_LEVELS : [];
  const filtered = [...base, ...input].filter(
    (item): item is string => typeof item === 'string' && VALID_LEVEL_IDS.has(item)
  );
  return Array.from(new Set(filtered)).slice(0, 40);
}

/**
 * One-time migration: moves the old shared localStorage key to the anonymous key and deletes it.
 */
function migrateLegacyProgressOnce(): void {
  try {
    const legacyRaw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (legacyRaw !== null) {
      if (window.localStorage.getItem(ANON_STORAGE_KEY) === null) {
        window.localStorage.setItem(ANON_STORAGE_KEY, legacyRaw);
      }
      window.localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
  } catch {
    // Ignore storage access failures
  }
}

export function getDefaultProgress(): LocalProgressState {
  return {
    unlockedLevels: [...INITIAL_UNLOCKED_LEVELS],
    completedLevels: [],
    attempts: [],
    failedCriterionCounts: {},
  };
}

export function loadLocalProgress(uid?: string | null): LocalProgressState {
  migrateLegacyProgressOnce();
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return getDefaultProgress();
    const parsed = JSON.parse(raw) as Partial<LocalProgressState>;
    const unlocked = sanitizeLevelList(parsed.unlockedLevels, true);
    const completed = sanitizeLevelList(parsed.completedLevels, false);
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

export function saveLocalProgress(state: LocalProgressState, uid?: string | null): void {
  try {
    const sanitized: LocalProgressState = {
      unlockedLevels: sanitizeLevelList(state.unlockedLevels, true),
      completedLevels: sanitizeLevelList(state.completedLevels, false),
      attempts: state.attempts.slice(0, 200),
      failedCriterionCounts: state.failedCriterionCounts ?? {},
    };
    window.localStorage.setItem(getStorageKey(uid), JSON.stringify(sanitized));
  } catch {
    // Graceful fallback if localStorage quota is full or blocked
  }
}

export function clearAnonProgress(): void {
  try {
    window.localStorage.removeItem(ANON_STORAGE_KEY);
    window.localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    // Ignore storage access failures
  }
}

export function hasMeaningfulProgress(state: LocalProgressState): boolean {
  if (state.completedLevels.length > 0) return true;
  if (state.attempts.length > 0) return true;
  return state.unlockedLevels.some((lvl) => !INITIAL_UNLOCKED_LEVELS.includes(lvl));
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 64) || 'item';
}

function sanitizeDisplayName(user: User): string {
  const name = (user.displayName || user.email?.split('@')[0] || 'Estudiante').trim();
  return name.slice(0, 120) || 'Estudiante';
}

/**
 * Loads user progress from Firestore for the given user, creating the parent /users/{uid} doc if absent
 * and merging ONLY that same user's local cache (never anonymous or another account's progress).
 */
export async function syncProgressFromFirestore(
  user: User,
  userLocalState: LocalProgressState
): Promise<LocalProgressState> {
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);

  let unlocked = sanitizeLevelList(userLocalState.unlockedLevels, true);
  let completed = sanitizeLevelList(userLocalState.completedLevels, false);

  let docSnap;
  try {
    docSnap = await getDoc(userRef);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, userPath);
  }

  if (docSnap.exists()) {
    const data = docSnap.data();
    const remoteUnlocked = sanitizeLevelList(data.unlockedLevels, true);
    const remoteCompleted = sanitizeLevelList(data.completedLevels, false);
    unlocked = sanitizeLevelList([...remoteUnlocked, ...unlocked], true);
    completed = sanitizeLevelList([...remoteCompleted, ...completed], false);

    // If this user's local cache had newer unlocks, push merged progress to Firestore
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
  } catch {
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

  // Merge remote & user-local attempts by ID
  const seen = new Set<string>();
  const mergedAttempts: AttemptRecord[] = [];
  for (const att of [...remoteAttempts, ...userLocalState.attempts]) {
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
    failedCriterionCounts: userLocalState.failedCriterionCounts,
  };
  saveLocalProgress(merged, user.uid);
  return merged;
}

/**
 * Merges anonymous progress into the signed-in user's account (only after explicit user consent),
 * persists it to Firestore, saves to the user's local key, and deletes the anonymous progress.
 */
export async function mergeAnonProgressIntoAccount(
  user: User,
  currentAccountState: LocalProgressState,
  anonState: LocalProgressState
): Promise<LocalProgressState> {
  const mergedUnlocked = sanitizeLevelList(
    [...currentAccountState.unlockedLevels, ...anonState.unlockedLevels],
    true
  );
  const mergedCompleted = sanitizeLevelList(
    [...currentAccountState.completedLevels, ...anonState.completedLevels],
    false
  );

  const existingIds = new Set(currentAccountState.attempts.map((a) => a.id));
  const newAnonAttempts = anonState.attempts.filter((a) => !existingIds.has(a.id));

  const mergedAttempts = [...currentAccountState.attempts, ...newAnonAttempts]
    .sort((a, b) => b.createdAtIso.localeCompare(a.createdAtIso))
    .slice(0, 200);

  const mergedFailedCounts: Record<string, Record<string, number>> = {
    ...anonState.failedCriterionCounts,
    ...currentAccountState.failedCriterionCounts,
  };

  const merged: LocalProgressState = {
    unlockedLevels: mergedUnlocked,
    completedLevels: mergedCompleted,
    attempts: mergedAttempts,
    failedCriterionCounts: mergedFailedCounts,
  };

  // Persist locally to the user's key and clear anonymous storage immediately
  saveLocalProgress(merged, user.uid);
  clearAnonProgress();

  // Push merged unlocked/completed levels and anonymous attempts to Firestore
  const userPath = `users/${user.uid}`;
  const userRef = doc(db, 'users', user.uid);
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
        unlockedLevels: mergedUnlocked,
        completedLevels: mergedCompleted,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, userPath);
    }
  } else {
    try {
      await updateDoc(userRef, {
        unlockedLevels: mergedUnlocked,
        completedLevels: mergedCompleted,
        updatedAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, userPath);
    }
  }

  for (const att of newAnonAttempts) {
    const safeAttemptId = sanitizeId(att.id);
    const attemptPath = `users/${user.uid}/attempts/${safeAttemptId}`;
    const attemptRef = doc(db, 'users', user.uid, 'attempts', safeAttemptId);
    const clampedScore = Math.max(0, Math.min(100, Math.round(att.score)));
    const approvedStrict = Boolean(att.approved && clampedScore === 100);

    try {
      await setDoc(attemptRef, {
        userId: user.uid,
        activityId: sanitizeId(att.activityId),
        activityTitle: (att.activityTitle || 'Actividad').slice(0, 180),
        module: att.module,
        attemptNumber: Math.max(1, Math.min(500, Math.round(att.attemptNumber))),
        score: clampedScore,
        approved: approvedStrict,
        feedback: (att.feedback || '').slice(0, 1200),
        failedCriteriaCount: Math.max(0, Math.min(20, Math.round(att.failedCriteriaCount))),
        createdAt: serverTimestamp(),
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, attemptPath);
    }
  }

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

  const boundedUnlocked = sanitizeLevelList(unlockedLevels, true);
  const boundedCompleted = sanitizeLevelList(completedLevels, false);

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
