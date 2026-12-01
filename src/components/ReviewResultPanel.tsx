import { useEffect, useMemo } from 'react';
import confetti from 'canvas-confetti';
import { ArrowRight, CheckCircle2, Lightbulb, RotateCcw, Sparkles, XCircle } from 'lucide-react';
import type { ModuleId, TutorReviewResult } from '../types';
import { CONSEJOS_TACAL } from '../lib/wordDocxEngine';

interface ReviewResultPanelProps {
  result: TutorReviewResult;
  attemptNumber: number;
  moduleId?: ModuleId;
  hasNextLevel: boolean;
  nextLevelTitle?: string;
  isSignedIn?: boolean;
  authLoading?: boolean;
  onSignIn?: () => void;
  onRetry: () => void;
  onNextLevel: () => void;
  onGenerateNew: () => void;
  generatingNew: boolean;
}

export function ReviewResultPanel({
  result,
  attemptNumber,
  moduleId,
  hasNextLevel,
  nextLevelTitle,
  isSignedIn = true,
  authLoading = false,
  onSignIn,
  onRetry,
  onNextLevel,
  onGenerateNew,
  generatingNew,
}: ReviewResultPanelProps) {
  useEffect(() => {
    if (result.aprobado) {
      const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (!reduced) {
        void confetti({
          particleCount: 85,
          spread: 70,
          origin: { y: 0.65 },
          colors: ['#0F4C5C', '#059669', '#10B981', '#38BDF8'],
        });
      }
    }
  }, [result.aprobado, attemptNumber]);

  const consejoTacal = useMemo(() => {
    if (moduleId !== 'word') return null;
    const idx = Math.floor(Math.random() * CONSEJOS_TACAL.length);
    return CONSEJOS_TACAL[idx];
  }, [moduleId, attemptNumber, result]);

  const passedCount = result.criterios.filter((c) => c.cumple).length;

  return (
    <section
      aria-label="Resultado de la revisión"
      className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8 space-y-6"
    >
      {/* Top Score Banner */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-6 pb-6 border-b border-slate-100">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs text-slate-500">
            <span className="tabular-nums">Intento #{attemptNumber}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {passedCount} de {result.criterios.length} criterios cumplidos
            </span>
          </div>
          <h2 className="font-display text-2xl sm:text-3xl font-bold text-slate-900">
            {result.aprobado ? '¡Excelente! 🎉 Actividad aprobada' : 'Revisa las pistas y corrige'}
          </h2>
          <p className="text-sm sm:text-base text-slate-600 leading-relaxed max-w-2xl">
            {result.comentario_general}
          </p>
        </div>

        <div
          className={`rounded-xl px-6 py-4 text-center shrink-0 border ${
            result.aprobado
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-slate-50 border-slate-200 text-slate-900'
          }`}
        >
          <p className="text-xs font-medium text-slate-500">Puntaje obtenido</p>
          <p className="font-display text-4xl font-extrabold tabular-nums leading-none mt-1">
            {result.puntaje}
            <span className="text-lg font-medium text-slate-400">/100</span>
          </p>
        </div>
      </div>

      {/* Criteria list */}
      <div className="space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">Detalle por criterio de la rúbrica</h3>
        <div className="space-y-2.5">
          {result.criterios.map((crit, idx) => (
            <div
              key={`${crit.nombre}-${idx}`}
              className={`rounded-lg border p-4 space-y-1.5 ${
                crit.cumple
                  ? 'bg-emerald-50/40 border-emerald-200/80'
                  : 'bg-red-50/40 border-red-200/80'
              }`}
            >
              <div className="flex items-start gap-2.5">
                {crit.cumple ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                ) : (
                  <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-1 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{crit.nombre}</p>
                    <span
                      className={`text-xs font-medium ${
                        crit.cumple ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {crit.cumple ? 'Cumple' : 'Por corregir'}
                    </span>
                  </div>
                  <div className="flex items-start gap-2 text-sm text-slate-700 leading-relaxed">
                    {!crit.cumple && (
                      <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <p>{crit.pista}</p>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Consejo TACAL for Word activities */}
      {consejoTacal && (
        <div className="rounded-lg bg-[#EDF5F7]/70 border border-[#0F4C5C]/20 p-4 flex items-start gap-3">
          <Lightbulb className="w-4 h-4 text-[#0F4C5C] shrink-0 mt-0.5" />
          <div className="space-y-0.5 text-sm">
            <p className="text-xs font-semibold text-[#0F4C5C]">Consejo TACAL</p>
            <p className="text-slate-700 leading-relaxed">{consejoTacal}</p>
          </div>
        </div>
      )}

      {/* Action buttons */}
      <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center gap-3">
        {result.aprobado ? (
          <>
            {hasNextLevel && (
              <button
                type="button"
                onClick={onNextLevel}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-emerald-700 hover:bg-emerald-800 rounded-lg transition-colors cursor-pointer"
              >
                <span>Siguiente actividad{nextLevelTitle ? `: ${nextLevelTitle}` : ''}</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={generatingNew || !isSignedIn}
              title={
                !isSignedIn
                  ? 'Inicia sesión con Google para generar un nuevo ejercicio con IA'
                  : undefined
              }
              onClick={onGenerateNew}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-[#0F4C5C] bg-[#EDF5F7] hover:bg-[#DDEBEF] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors cursor-pointer"
            >
              <Sparkles className="w-4 h-4" />
              <span>{generatingNew ? 'Generando ejercicio...' : 'Practicar con un ejercicio nuevo'}</span>
            </button>
            {!isSignedIn && onSignIn && (
              <button
                type="button"
                disabled={authLoading}
                onClick={onSignIn}
                className="text-xs font-medium text-[#0F4C5C] hover:underline cursor-pointer"
              >
                Inicia sesión con Google para generar ejercicios con IA
              </button>
            )}
          </>
        ) : (
          <button
            type="button"
            onClick={onRetry}
            className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] rounded-lg transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
            <span>Corregir mi trabajo</span>
          </button>
        )}
      </div>
    </section>
  );
}
