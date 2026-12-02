/**
 * Pruebas de las reglas de Firestore ("Dirty Dozen" de security_spec.md) contra el emulador.
 * Ejecutar con: npm run test:rules
 *
 * Cada caso negativo parte de un documento válido (que el caso positivo demuestra que se acepta)
 * y cambia una sola cosa, para que el rechazo se deba a la regla que se está probando.
 */
import fs from 'fs';
import path from 'path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  Timestamp,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Firestore,
} from 'firebase/firestore';
import { afterAll, beforeAll, beforeEach, describe, it } from 'vitest';

const PROJECT_ID = 'demo-practica-administrativa';
let env: RulesTestEnvironment;

beforeAll(async () => {
  const [host, port] = (process.env.FIRESTORE_EMULATOR_HOST ?? '127.0.0.1:8080').split(':');
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      host,
      port: Number(port),
      rules: fs.readFileSync(path.resolve(__dirname, '../../firestore.rules'), 'utf8'),
    },
  });
});

afterAll(async () => {
  await env?.cleanup();
});

beforeEach(async () => {
  await env.clearFirestore();
});

function dbFor(uid: string, emailVerified = true): Firestore {
  return env.authenticatedContext(uid, { email_verified: emailVerified }).firestore() as unknown as Firestore;
}

function progressPayload(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    userId: uid,
    displayName: 'Camila',
    unlockedLevels: ['C1', 'E1', 'W0'],
    completedLevels: [],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
    ...overrides,
  };
}

function attemptPayload(uid: string, overrides: Record<string, unknown> = {}) {
  return {
    userId: uid,
    activityId: 'C1',
    activityTitle: 'Clasificación de cuentas',
    module: 'contabilidad',
    attemptNumber: 1,
    score: 80,
    approved: false,
    feedback: 'Revisa el patrimonio.',
    failedCriteriaCount: 1,
    createdAt: serverTimestamp(),
    ...overrides,
  };
}

async function seedUser(uid: string) {
  await assertSucceeds(setDoc(doc(dbFor(uid), 'users', uid), progressPayload(uid)));
}

async function seedAttempt(uid: string, attemptId: string) {
  await assertSucceeds(setDoc(doc(dbFor(uid), 'users', uid, 'attempts', attemptId), attemptPayload(uid)));
}

describe('casos válidos (control positivo)', () => {
  it('el dueño crea, lee y actualiza su progreso', async () => {
    const db = dbFor('userA');
    await seedUser('userA');
    await assertSucceeds(getDoc(doc(db, 'users', 'userA')));
    await assertSucceeds(
      updateDoc(doc(db, 'users', 'userA'), {
        unlockedLevels: ['C1', 'C2', 'E1', 'W0'],
        completedLevels: ['C1'],
        updatedAt: serverTimestamp(),
      })
    );
  });

  it('el dueño registra un intento aprobado con 100 y lista sus intentos', async () => {
    await seedUser('userA');
    const db = dbFor('userA');
    await assertSucceeds(
      setDoc(doc(db, 'users', 'userA', 'attempts', 'att_ok'), attemptPayload('userA', { score: 100, approved: true, failedCriteriaCount: 0 }))
    );
    // Misma consulta que usa src/lib/storage.ts.
    const attempts = collection(db, 'users', 'userA', 'attempts');
    await assertSucceeds(getDocs(query(attempts, where('userId', '==', 'userA'), orderBy('createdAt', 'desc'))));
  });

  it('listar intentos sin filtrar por userId se rechaza (la regla exige el filtro)', async () => {
    await seedUser('userA');
    await assertFails(getDocs(collection(dbFor('userA'), 'users', 'userA', 'attempts')));
  });
});

describe('Dirty Dozen: todos deben ser rechazados', () => {
  it('1. campo extra (isAdmin) al crear el progreso', async () => {
    await assertFails(setDoc(doc(dbFor('userA'), 'users', 'userA'), progressPayload('userA', { isAdmin: true })));
  });

  it('2. leer el progreso de otro usuario', async () => {
    await seedUser('userA');
    await assertFails(getDoc(doc(dbFor('userB'), 'users', 'userA')));
  });

  it('2b. listar los intentos de otro usuario', async () => {
    await seedUser('userA');
    await seedAttempt('userA', 'att_1');
    const attempts = collection(dbFor('userB'), 'users', 'userA', 'attempts');
    await assertFails(getDocs(query(attempts, where('userId', '==', 'userA'))));
    await assertFails(getDoc(doc(dbFor('userB'), 'users', 'userA', 'attempts', 'att_1')));
  });

  it('3. listar toda la colección /users', async () => {
    await seedUser('userA');
    await assertFails(getDocs(collection(dbFor('userA'), 'users')));
  });

  it('4. escribir con correo no verificado', async () => {
    await assertFails(setDoc(doc(dbFor('userA', false), 'users', 'userA'), progressPayload('userA')));
  });

  it('5. suplantar identidad (userId de otro usuario en el documento)', async () => {
    await assertFails(setDoc(doc(dbFor('userA'), 'users', 'userA'), progressPayload('userA', { userId: 'userB' })));
  });

  it('6. createdAt/updatedAt con fecha del cliente', async () => {
    const forged = Timestamp.fromDate(new Date('2020-01-01T00:00:00Z'));
    await assertFails(
      setDoc(doc(dbFor('userA'), 'users', 'userA'), progressPayload('userA', { createdAt: forged, updatedAt: forged }))
    );
  });

  it('7. id de intento envenenado (demasiado largo)', async () => {
    await seedUser('userA');
    await assertFails(setDoc(doc(dbFor('userA'), 'users', 'userA', 'attempts', 'a'.repeat(160)), attemptPayload('userA')));
  });

  it('8. intento huérfano sin documento de usuario', async () => {
    await assertFails(setDoc(doc(dbFor('userOrphan'), 'users', 'userOrphan', 'attempts', 'att_1'), attemptPayload('userOrphan')));
  });

  it('9. intento aprobado con puntaje menor a 100', async () => {
    await seedUser('userA');
    await assertFails(
      setDoc(doc(dbFor('userA'), 'users', 'userA', 'attempts', 'att_cheat'), attemptPayload('userA', { score: 60, approved: true }))
    );
  });

  it('10. modificar campos inmutables del progreso (createdAt, userId)', async () => {
    await seedUser('userA');
    const ref = doc(dbFor('userA'), 'users', 'userA');
    await assertFails(
      updateDoc(ref, { createdAt: Timestamp.fromDate(new Date('2026-01-01T00:00:00Z')), updatedAt: serverTimestamp() })
    );
    await assertFails(updateDoc(ref, { userId: 'userB', updatedAt: serverTimestamp() }));
  });

  it('11. modificar un intento ya registrado', async () => {
    await seedUser('userA');
    await seedAttempt('userA', 'att_1');
    await assertFails(
      updateDoc(doc(dbFor('userA'), 'users', 'userA', 'attempts', 'att_1'), { score: 100, approved: true })
    );
  });

  it('12. desbordar listas o textos (45 niveles, niveles inventados, feedback de 2000 caracteres)', async () => {
    await seedUser('userA');
    const ref = doc(dbFor('userA'), 'users', 'userA');
    await assertFails(
      updateDoc(ref, { unlockedLevels: Array.from({ length: 45 }, () => 'C1'), updatedAt: serverTimestamp() })
    );
    await assertFails(updateDoc(ref, { unlockedLevels: ['C1', 'Z99'], updatedAt: serverTimestamp() }));
    await assertFails(
      setDoc(doc(dbFor('userA'), 'users', 'userA', 'attempts', 'att_big'), attemptPayload('userA', { feedback: 'x'.repeat(2000) }))
    );
  });
});
