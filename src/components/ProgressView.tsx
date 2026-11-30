import { useState } from 'react';
import { CheckCircle2, Clock, XCircle } from 'lucide-react';
import type { Activity, AttemptRecord, ModuleId } from '../types';

interface ProgressViewProps {
  activities: Activity[];
  attempts: AttemptRecord[];
  completedLevels: string[];
  isSignedIn: boolean;
  onSelectModule: (mod: ModuleId) => void;
}

export function ProgressView({
  activities,
  attempts,
  completedLevels,
  isSignedIn,
  onSelectModule,
}: ProgressViewProps) {
  const [filter, setFilter] = useState<'todos' | ModuleId>('todos');

  const filtered = filter === 'todos' ? attempts : attempts.filter((a) => a.module === filter);
  const avgScore =
    attempts.length > 0
      ? Math.round(attempts.reduce((acc, a) => acc + a.score, 0) / attempts.length)
      : 0;

  const formatDate = (iso: string) => {
    try {
      return new Intl.DateTimeFormat('es-CL', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      }).format(new Date(iso));
    } catch {
      return iso;
    }
  };

  const moduleLabels: Record<ModuleId, string> = {
    contabilidad: 'Contabilidad',
    excel: 'Excel',
    word: 'Word',
  };

  const coreActivities = activities.filter((a) => !a.opcional);
  const completedCoreCount = coreActivities.filter((a) => completedLevels.includes(a.id)).length;

  return (
    <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 sm:py-12 space-y-8">
      <header className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">Mi progreso</h1>
        <p className="text-sm text-slate-600">
          {isSignedIn
            ? 'Tu progreso e historial de intentos se sincronizan automáticamente con tu cuenta de Google.'
            : 'Tu progreso se guarda en este navegador. Inicia sesión con Google arriba si quieres conservarlo en otros dispositivos.'}
        </p>
      </header>

      {/* Summary metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Niveles aprobados al 100%</p>
          <p className="font-display text-2xl font-bold text-slate-900 tabular-nums">
            {completedCoreCount}{' '}
            <span className="text-base font-normal text-slate-400">/ {coreActivities.length}</span>
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Total de revisiones realizadas</p>
          <p className="font-display text-2xl font-bold text-slate-900 tabular-nums">
            {attempts.length}
          </p>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
          <p className="text-xs font-medium text-slate-500">Puntaje promedio histórico</p>
          <p className="font-display text-2xl font-bold text-[#0F4C5C] tabular-nums">
            {attempts.length > 0 ? `${avgScore} / 100` : '—'}
          </p>
        </div>
      </section>

      {/* Filter tabs + attempts list */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <h2 className="font-display text-lg font-bold text-slate-900">Historial de intentos</h2>
          <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
            {(['todos', 'contabilidad', 'excel', 'word'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setFilter(tab)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === tab
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab === 'todos' ? 'Todos' : moduleLabels[tab]}
              </button>
            ))}
          </div>
        </div>

        {filtered.length === 0 ? (
          <div className="bg-white border border-slate-200 rounded-xl p-10 text-center space-y-3">
            <Clock className="w-8 h-8 text-slate-300 mx-auto" />
            <p className="text-sm font-medium text-slate-700">Aún no hay intentos registrados en esta vista</p>
            <p className="text-xs text-slate-500">
              Abre una actividad y presiona «Revisar mi trabajo» para guardar tu avance aquí.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => onSelectModule(filter === 'todos' ? 'contabilidad' : filter)}
                className="px-4 py-2 text-xs font-semibold text-white bg-[#0F4C5C] rounded-lg hover:bg-[#0B3744] cursor-pointer"
              >
                Ir a practicar
              </button>
            </div>
          </div>
        ) : (
          <div className="bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            {filtered.map((att) => (
              <div key={att.id} className="p-5 space-y-2">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                      <span className="font-medium text-[#0F4C5C]">{moduleLabels[att.module]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono">{att.activityId.split('_gen_')[0]}</span>
                      <span aria-hidden="true">·</span>
                      <span className="tabular-nums">Intento #{att.attemptNumber}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDate(att.createdAtIso)}</span>
                    </div>
                    <h3 className="font-semibold text-slate-900 text-sm sm:text-base">
                      {att.activityTitle}
                    </h3>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {att.approved ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                    ) : (
                      <XCircle className="w-4 h-4 text-red-500" />
                    )}
                    <span
                      className={`font-display text-lg font-bold tabular-nums ${
                        att.approved ? 'text-emerald-700' : 'text-slate-900'
                      }`}
                    >
                      {att.score}/100
                    </span>
                  </div>
                </div>

                {att.feedback && (
                  <p className="text-sm text-slate-600 leading-relaxed">{att.feedback}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
