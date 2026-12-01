import { useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import actividadesData from '../actividades.json';
import type { Activity, AttemptRecord, LocalProgressState, ModuleId, TutorReviewResult } from './types';
import { auth, signInWithGoogle, signOutUser } from './lib/firebase';
import {
  loadLocalProgress,
  persistAttemptToFirestore,
  saveLocalProgress,
  syncProgressFromFirestore,
} from './lib/storage';
import { ErrorBoundary } from './components/ErrorBoundary';
import { TopBar, type NavDestination } from './components/TopBar';
import { HomeView } from './components/HomeView';
import { LevelMapView } from './components/LevelMapView';
import { ActivityWorkspaceView } from './components/ActivityWorkspaceView';
import { ProgressView } from './components/ProgressView';

const BASE_ACTIVITIES = actividadesData.actividades as Activity[];
const PLAN_DE_CUENTAS = actividadesData.planDeCuentas as string[];

type AppView =
  | { screen: 'inicio' }
  | { screen: 'mapa'; moduleId: ModuleId }
  | { screen: 'actividad'; moduleId: ModuleId; activity: Activity }
  | { screen: 'progreso' };

function PracticaAdministrativaApp() {
  const [view, setView] = useState<AppView>({ screen: 'inicio' });
  const [progress, setProgress] = useState<LocalProgressState>(() => loadLocalProgress());
  const [user, setUser] = useState<User | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(false);
  const [authBannerError, setAuthBannerError] = useState<string | null>(null);

  // Listen to Firebase Auth state & sync Firestore when signed in
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const currentLocal = loadLocalProgress();
          const synced = await syncProgressFromFirestore(firebaseUser, currentLocal);
          setProgress(synced);
        } catch (err) {
          console.error('Error sincronizando con Firestore:', err);
        }
      }
    });
    return () => unsubscribe();
  }, []);

  const handleSignIn = async () => {
    setAuthLoading(true);
    setAuthBannerError(null);
    try {
      await signInWithGoogle();
    } catch (err) {
      console.error(err);
      setAuthBannerError('No se pudo iniciar sesión con Google. Puedes seguir practicando y tu avance se guarda en este navegador.');
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSignOut = async () => {
    try {
      await signOutUser();
    } catch (err) {
      console.error(err);
    }
  };

  const currentNav: NavDestination = useMemo(() => {
    if (view.screen === 'inicio') return 'inicio';
    if (view.screen === 'progreso') return 'progreso';
    return view.moduleId;
  }, [view]);

  const handleTopNavigate = (dest: NavDestination) => {
    if (dest === 'inicio') {
      setView({ screen: 'inicio' });
    } else if (dest === 'progreso') {
      setView({ screen: 'progreso' });
    } else {
      setView({ screen: 'mapa', moduleId: dest });
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const getNextLevelInModule = (activity: Activity): Activity | undefined => {
    const modActs = BASE_ACTIVITIES.filter((a) => a.modulo === activity.modulo).sort(
      (a, b) => a.orden - b.orden
    );
    const baseId = activity.baseId || activity.id;
    const idx = modActs.findIndex((a) => a.id === baseId);
    if (idx === -1 || idx >= modActs.length - 1) return undefined;
    return modActs[idx + 1];
  };

  const handleReviewCompleted = async (
    activity: Activity,
    result: TutorReviewResult,
    attemptNumber: number
  ) => {
    const baseId = activity.baseId || activity.id;
    const nextLevel = getNextLevelInModule(activity);

    const nextUnlocked = new Set(progress.unlockedLevels);
    const nextCompleted = new Set(progress.completedLevels);

    if (result.aprobado) {
      nextCompleted.add(baseId);
      if (nextLevel) {
        nextUnlocked.add(nextLevel.id);
      }
    }

    // Track per-criterion failed attempt counts (for progressive hints after 3 fails)
    const prevCounts = { ...(progress.failedCriterionCounts[baseId] ?? {}) };
    for (const c of result.criterios) {
      if (c.cumple) {
        prevCounts[c.nombre] = 0;
      } else {
        prevCounts[c.nombre] = (prevCounts[c.nombre] ?? 0) + 1;
      }
    }

    const newAttempt: AttemptRecord = {
      id: `att_${baseId}_${Date.now()}`,
      activityId: baseId,
      activityTitle: activity.titulo,
      module: activity.modulo,
      attemptNumber,
      score: result.puntaje,
      approved: result.aprobado,
      feedback: result.comentario_general,
      failedCriteriaCount: result.criterios.filter((c) => !c.cumple).length,
      createdAtIso: new Date().toISOString(),
    };

    const updatedState: LocalProgressState = {
      unlockedLevels: Array.from(nextUnlocked),
      completedLevels: Array.from(nextCompleted),
      attempts: [newAttempt, ...progress.attempts].slice(0, 200),
      failedCriterionCounts: {
        ...progress.failedCriterionCounts,
        [baseId]: prevCounts,
      },
    };

    setProgress(updatedState);
    saveLocalProgress(updatedState);

    if (user) {
      try {
        await persistAttemptToFirestore(
          user,
          newAttempt,
          updatedState.unlockedLevels,
          updatedState.completedLevels
        );
      } catch (err) {
        console.error('Error guardando intento en Firestore:', err);
      }
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F8F9] text-slate-900">
      <TopBar
        currentView={currentNav}
        onNavigate={handleTopNavigate}
        user={user}
        authLoading={authLoading}
        onSignIn={() => void handleSignIn()}
        onSignOut={() => void handleSignOut()}
      />

      {authBannerError && (
        <div className="max-w-7xl mx-auto w-full px-4 sm:px-6 pt-4">
          <div className="bg-amber-50 border border-amber-200 text-amber-900 text-xs px-4 py-2.5 rounded-lg flex items-center justify-between gap-4">
            <span>{authBannerError}</span>
            <button
              type="button"
              onClick={() => setAuthBannerError(null)}
              className="font-semibold hover:underline cursor-pointer"
            >
              Cerrar
            </button>
          </div>
        </div>
      )}

      <div className="flex-1">
        {view.screen === 'inicio' && (
          <HomeView
            activities={BASE_ACTIVITIES}
            completedLevels={progress.completedLevels}
            unlockedLevels={progress.unlockedLevels}
            totalAttempts={progress.attempts.length}
            onSelectModule={(mod) => setView({ screen: 'mapa', moduleId: mod })}
            onOpenProgress={() => setView({ screen: 'progreso' })}
          />
        )}

        {view.screen === 'mapa' && (
          <LevelMapView
            moduleId={view.moduleId}
            activities={BASE_ACTIVITIES.filter((a) => a.modulo === view.moduleId)}
            unlockedLevels={progress.unlockedLevels}
            completedLevels={progress.completedLevels}
            attempts={progress.attempts}
            onBack={() => setView({ screen: 'inicio' })}
            onSelectActivity={(act) =>
              setView({ screen: 'actividad', moduleId: view.moduleId, activity: act })
            }
          />
        )}

        {view.screen === 'actividad' && (
          <ActivityWorkspaceView
            activity={view.activity}
            planDeCuentas={PLAN_DE_CUENTAS}
            attemptCount={
              progress.attempts.filter(
                (a) => a.activityId === (view.activity.baseId || view.activity.id)
              ).length
            }
            failedCriterionCounts={
              progress.failedCriterionCounts[view.activity.baseId || view.activity.id] ?? {}
            }
            hasNextLevel={Boolean(getNextLevelInModule(view.activity))}
            nextLevelTitle={getNextLevelInModule(view.activity)?.titulo}
            isSignedIn={Boolean(user)}
            authLoading={authLoading}
            onSignIn={() => void handleSignIn()}
            onBackToMap={() => setView({ screen: 'mapa', moduleId: view.moduleId })}
            onGoToNextLevel={() => {
              const next = getNextLevelInModule(view.activity);
              if (next) {
                setView({ screen: 'actividad', moduleId: view.moduleId, activity: next });
                window.scrollTo({ top: 0, behavior: 'smooth' });
              } else {
                setView({ screen: 'mapa', moduleId: view.moduleId });
              }
            }}
            onActivityReplaced={(newActivity) =>
              setView({ screen: 'actividad', moduleId: view.moduleId, activity: newActivity })
            }
            onReviewCompleted={handleReviewCompleted}
          />
        )}

        {view.screen === 'progreso' && (
          <ProgressView
            activities={BASE_ACTIVITIES}
            attempts={progress.attempts}
            completedLevels={progress.completedLevels}
            isSignedIn={Boolean(user)}
            onSelectModule={(mod) => setView({ screen: 'mapa', moduleId: mod })}
          />
        )}
      </div>

      <footer className="border-t border-slate-200 bg-white mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-slate-500">
          <span>Práctica Administrativa · Curso Asistente Administrativo Contable (Chile)</span>
          <span>
            {user
              ? `Progreso sincronizado en la nube (${user.displayName || 'Cuenta Google'})`
              : 'Progreso guardado localmente en este navegador'}
          </span>
        </div>
      </footer>
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <PracticaAdministrativaApp />
    </ErrorBoundary>
  );
}
