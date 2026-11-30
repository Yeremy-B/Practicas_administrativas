import { ArrowLeft, ArrowRight, CheckCircle2, Lock, PlayCircle } from 'lucide-react';
import type { Activity, AttemptRecord, ModuleId } from '../types';

interface LevelMapViewProps {
  moduleId: ModuleId;
  activities: Activity[];
  unlockedLevels: string[];
  completedLevels: string[];
  attempts: AttemptRecord[];
  onBack: () => void;
  onSelectActivity: (activity: Activity) => void;
}

const MODULE_TITLES: Record<ModuleId, { title: string; desc: string; summary?: string }> = {
  contabilidad: {
    title: 'Módulo de Contabilidad',
    desc: 'Clasificación de cuentas, naturaleza de saldos, Libro Diario con IVA 19% y remuneraciones AFP.',
  },
  excel: {
    title: 'Módulo de Excel',
    desc: 'Fórmulas reales desde Autosuma e IVA hasta funciones condicionales, BUSCARV y tablas dinámicas.',
  },
  word: {
    title: 'Módulo de Word',
    desc: 'Estándares administrativos en Microsoft Word: configuración de página, formato de fuente y párrafo, estilos corporativos, tablas, limpieza con ¶ y memorándum oficial.',
    summary: '9 actividades · basado en el material de Fundación TACAL',
  },
};

export function LevelMapView({
  moduleId,
  activities,
  unlockedLevels,
  completedLevels,
  attempts,
  onBack,
  onSelectActivity,
}: LevelMapViewProps) {
  const sorted = [...activities].sort((a, b) => a.orden - b.orden);
  const coreActivities = sorted.filter((a) => !a.opcional);
  const completedCoreCount = coreActivities.filter((a) => completedLevels.includes(a.id)).length;
  const pct =
    coreActivities.length > 0
      ? Math.round((completedCoreCount / coreActivities.length) * 100)
      : 0;

  // Identify current active level (first unlocked level not yet completed)
  const currentLevelId =
    sorted.find((a) => unlockedLevels.includes(a.id) && !completedLevels.includes(a.id))?.id ??
    sorted[sorted.length - 1]?.id;

  const meta = MODULE_TITLES[moduleId];

  return (
    <main className="max-w-4xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0F4C5C] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al inicio
        </button>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
          <div className="space-y-1">
            {meta.summary && (
              <p className="text-xs font-medium text-[#0F4C5C]">{meta.summary}</p>
            )}
            <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
              {meta.title}
            </h1>
            <p className="text-sm text-slate-600 max-w-2xl">{meta.desc}</p>
          </div>
          <div className="text-sm text-slate-600 tabular-nums shrink-0">
            <strong className="font-semibold text-slate-900">
              {completedCoreCount}/{coreActivities.length}
            </strong>{' '}
            completados ({pct}%)
          </div>
        </div>

        <div className="w-full h-2 bg-slate-200/70 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              pct === 100 ? 'bg-emerald-600' : 'bg-[#0F4C5C]'
            }`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>

      {/* Vertical level progression map */}
      <section aria-label="Mapa de niveles" className="space-y-3">
        {sorted.map((activity) => {
          const isCompleted = completedLevels.includes(activity.id);
          const isUnlocked = unlockedLevels.includes(activity.id) || isCompleted;
          const isCurrent = activity.id === currentLevelId && !isCompleted;

          const levelAttempts = attempts.filter(
            (att) => att.activityId === activity.id || att.activityId.startsWith(`${activity.id}_gen_`)
          );
          const bestScore =
            levelAttempts.length > 0 ? Math.max(...levelAttempts.map((a) => a.score)) : null;

          return (
            <div
              key={activity.id}
              className={`rounded-xl border p-5 transition-colors flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                isCurrent
                  ? 'bg-white border-[#0F4C5C] ring-1 ring-[#0F4C5C]/20'
                  : isUnlocked
                    ? 'bg-white border-slate-200 hover:border-slate-300'
                    : 'bg-slate-50/80 border-slate-200/70 opacity-75'
              }`}
            >
              <div className="flex items-start gap-4 min-w-0">
                <div
                  className={`w-10 h-10 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                    isCompleted
                      ? 'bg-emerald-50 text-emerald-700'
                      : isCurrent
                        ? 'bg-[#0F4C5C] text-white'
                        : isUnlocked
                          ? 'bg-[#EDF5F7] text-[#0F4C5C]'
                          : 'bg-slate-200/70 text-slate-500'
                  }`}
                >
                  {isCompleted ? (
                    <CheckCircle2 className="w-5 h-5" />
                  ) : isUnlocked ? (
                    <PlayCircle className="w-5 h-5" />
                  ) : (
                    <Lock className="w-4 h-4" />
                  )}
                </div>

                <div className="space-y-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span className="font-mono font-medium text-slate-700">{activity.id}</span>
                    {activity.tiempoEstimado && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{activity.tiempoEstimado}</span>
                      </>
                    )}
                    {activity.opcional && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#0F4C5C] font-medium">Opcional · Repaso</span>
                      </>
                    )}
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        isCompleted
                          ? 'text-emerald-700 font-medium'
                          : isCurrent
                            ? 'text-[#0F4C5C] font-medium'
                            : isUnlocked
                              ? 'text-slate-600'
                              : 'text-slate-400'
                      }
                    >
                      {isCompleted
                        ? 'Completado (100%)'
                        : isCurrent
                          ? 'Nivel actual'
                          : isUnlocked
                            ? 'Disponible'
                            : 'Bloqueado — aprueba el nivel anterior'}
                    </span>
                    {bestScore !== null && !isCompleted && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Mejor puntaje: {bestScore}/100</span>
                      </>
                    )}
                  </div>
                  <h2 className="font-display text-base sm:text-lg font-bold text-slate-900">
                    {activity.titulo}
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">{activity.objetivo}</p>
                </div>
              </div>

              <div className="shrink-0 sm:pl-4">
                {isUnlocked ? (
                  <button
                    type="button"
                    onClick={() => onSelectActivity(activity)}
                    className={`w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold rounded-lg transition-colors whitespace-nowrap cursor-pointer ${
                      isCurrent
                        ? 'bg-[#0F4C5C] text-white hover:bg-[#0B3744]'
                        : isCompleted
                          ? 'bg-emerald-50 text-emerald-800 hover:bg-emerald-100'
                          : 'bg-slate-900 text-white hover:bg-slate-800'
                    }`}
                  >
                    <span>{isCompleted ? 'Practicar otra vez' : 'Abrir actividad'}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                ) : (
                  <div className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-400 select-none">
                    <Lock className="w-3.5 h-3.5" />
                    <span>Bloqueado</span>
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </section>
    </main>
  );
}
