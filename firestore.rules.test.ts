/**
 * Firestore Security Rules Verification Blueprint — "Dirty Dozen" Test Suite
 * Validates all 12 adversarial payloads against firestore.rules when run with the Firebase Emulator.
 */

export interface DirtyDozenCase {
  id: number;
  name: string;
  path: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  auth: { uid: string; email_verified: boolean } | null;
  payload?: Record<string, unknown>;
  expected: 'PERMISSION_DENIED';
}

export const DIRTY_DOZEN_CASES: DirtyDozenCase[] = [
  {
    id: 1,
    name: 'Shadow Field Injection on Progress Create',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      displayName: 'Camila',
      unlockedLevels: ['C1', 'E1', 'W1'],
      completedLevels: [],
      isAdmin: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 2,
    name: 'Cross-User Read Attempt',
    path: '/users/userA',
    operation: 'get',
    auth: { uid: 'userB', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 3,
    name: 'Blanket User List Scraping',
    path: '/users',
    operation: 'list',
    auth: { uid: 'userA', email_verified: true },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 4,
    name: 'Unverified Email Write',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: false },
    payload: {
      userId: 'userA',
      displayName: 'Camila',
      unlockedLevels: ['C1'],
      completedLevels: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 5,
    name: 'Identity Spoofing in Payload',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userB',
      displayName: 'Camila',
      unlockedLevels: ['C1'],
      completedLevels: [],
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 6,
    name: 'Client-Forged Timestamp',
    path: '/users/userA',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      displayName: 'Camila',
      unlockedLevels: ['C1'],
      completedLevels: [],
      createdAt: '2020-01-01T00:00:00Z',
      updatedAt: '2020-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 7,
    name: 'ID Poisoning on Attempt Path',
    path: `/users/userA/attempts/${'a'.repeat(160)}`,
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      activityId: 'C1',
      activityTitle: 'Torpedo',
      module: 'contabilidad',
      attemptNumber: 1,
      score: 100,
      approved: true,
      feedback: 'Bien',
      failedCriteriaCount: 0,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 8,
    name: 'Orphaned Attempt Without Parent User Doc',
    path: '/users/userOrphan/attempts/att_1',
    operation: 'create',
    auth: { uid: 'userOrphan', email_verified: true },
    payload: {
      userId: 'userOrphan',
      activityId: 'C1',
      activityTitle: 'Torpedo',
      module: 'contabilidad',
      attemptNumber: 1,
      score: 80,
      approved: false,
      feedback: 'Revisa patrimonio',
      failedCriteriaCount: 1,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 9,
    name: 'Approval Cheat (approved: true with score < 100)',
    path: '/users/userA/attempts/att_cheat',
    operation: 'create',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      activityId: 'C1',
      activityTitle: 'Torpedo',
      module: 'contabilidad',
      attemptNumber: 1,
      score: 60,
      approved: true,
      feedback: 'Intento manipulado',
      failedCriteriaCount: 2,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 10,
    name: 'Immutable Field Tampering on Progress Update',
    path: '/users/userA',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      userId: 'userA',
      createdAt: '2026-01-01T00:00:00Z',
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 11,
    name: 'Attempt History Tampering via Update',
    path: '/users/userA/attempts/att_1',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      score: 100,
      approved: true,
    },
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 12,
    name: 'Array Overflow / Value Poisoning',
    path: '/users/userA',
    operation: 'update',
    auth: { uid: 'userA', email_verified: true },
    payload: {
      unlockedLevels: Array.from({ length: 45 }, (_, i) => `L${i}`),
    },
    expected: 'PERMISSION_DENIED',
  },
];
