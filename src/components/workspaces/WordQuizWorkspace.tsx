import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Loader2,
  RefreshCw,
  RotateCcw,
  XCircle,
} from 'lucide-react';
import type {
  Activity,
  CodeValidationItem,
  CodeValidationReport,
  QuizQuestion,
  ShortcutItem,
} from '../../types';

interface WordQuizWorkspaceProps {
  activity: Activity;
  submitting: boolean;
  onQuizSubmit: (report: CodeValidationReport, studentWorkSummary: string) => Promise<void>;
}

const LETTERS: ('a' | 'b' | 'c' | 'd')[] = ['a', 'b', 'c', 'd'];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

function buildShortcutHint(item: ShortcutItem): string {
  const k = item.atajo;
  if (/^F\d+/i.test(k)) {
    return 'Piensa en la fila superior del teclado: esta acción se ejecuta directamente con una tecla de función (F1 a F12), sin presionar Ctrl.';
  }
  if (k.includes('Mayús') || k.includes('Shift')) {
    return 'Esta combinación usa Ctrl junto con la tecla Mayús (Shift) para aplicar una variante avanzada del comando.';
  }
  if (k.includes('Alt')) {
    return 'Para esta acción necesitas combinar Ctrl + Alt más una letra clave.';
  }
  const lowerAct = item.accion.toLowerCase();
  if (lowerAct.includes('alinear') || lowerAct.includes('justificar') || lowerAct.includes('centrar')) {
    return 'Los atajos de alineación en Word en español usan Ctrl + la inicial de la dirección (por ejemplo, Izquierda, Derecha, Justificar o Centrar — recuerda cuál letra ya está ocupada por Copiar).';
  }
  if (lowerAct.includes('copiar') || lowerAct.includes('cortar') || lowerAct.includes('pegar') || lowerAct.includes('deshacer') || lowerAct.includes('rehacer')) {
    return 'Este es uno de los atajos clásicos de edición del portapapeles o historial en la fila inferior del teclado (zona Z, X, C, V, Y).';
  }
  if (lowerAct.includes('negrita') || lowerAct.includes('cursiva') || lowerAct.includes('subrayado')) {
    return 'En Word en español, los estilos básicos de fuente usan Ctrl + la letra inicial de su nombre en español (salvo Cursiva, que evita chocar con Copiar).';
  }
  return 'En Word para Windows en español, relaciona la acción pedida con su letra inicial en español junto a Ctrl (evitando las teclas ya reservadas para Copiar o Imprimir).';
}

function buildQuizQuestions(activity: Activity): QuizQuestion[] {
  const spec = activity.wordQuizSpec;
  if (!spec) return [];

  if (spec.modo === 'fijo' && spec.preguntas && spec.preguntas.length > 0) {
    return spec.preguntas.map((q) => {
      const correctOption = q.alternativas.find((alt) => alt.letra === q.correcta);
      const shuffledAlts = shuffleArray(q.alternativas);
      const reassigned = shuffledAlts.map((alt, idx) => ({
        letra: LETTERS[idx] ?? alt.letra,
        texto: alt.texto,
      }));
      const newCorrectIdx = correctOption
        ? shuffledAlts.findIndex((alt) => alt === correctOption)
        : 0;
      const newCorrecta = LETTERS[newCorrectIdx >= 0 ? newCorrectIdx : 0] ?? 'a';

      return {
        ...q,
        alternativas: reassigned,
        correcta: newCorrecta,
      };
    });
  }

  if (spec.modo === 'atajos_aleatorios' && spec.bancoAtajos && spec.bancoAtajos.length >= 4) {
    const count = Math.min(spec.cantidadPreguntas ?? 10, spec.bancoAtajos.length);
    const chosen = shuffleArray(spec.bancoAtajos).slice(0, count);

    return chosen.map((item, idx) => {
      const distractors = shuffleArray(
        spec.bancoAtajos!.filter((other) => other.atajo !== item.atajo)
      )
        .slice(0, 3)
        .map((d) => d.atajo);

      const optionsText = shuffleArray([item.atajo, ...distractors]);
      const correctIdx = optionsText.indexOf(item.atajo);
      const correcta = LETTERS[correctIdx] ?? 'a';

      return {
        id: `w9_q_${idx + 1}_${item.atajo}`,
        pregunta: `¿Qué atajo de teclado sirve para «${item.accion}» en Word (Windows en español)?`,
        alternativas: optionsText.map((texto, i) => ({
          letra: LETTERS[i],
          texto,
        })),
        correcta,
        pista: buildShortcutHint(item),
      };
    });
  }

  return [];
}

export function WordQuizWorkspace({
  activity,
  submitting,
  onQuizSubmit,
}: WordQuizWorkspaceProps) {
  const [seed, setSeed] = useState(0);
  const allQuestions = useMemo(() => buildQuizQuestions(activity), [activity, seed]);

  // Active queue starts with all questions; on retry rounds contains ONLY missed questions
  const [activeQueue, setActiveQueue] = useState<QuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [selectedOption, setSelectedOption] = useState<'a' | 'b' | 'c' | 'd' | null>(null);
  const [checkedState, setCheckedState] = useState<'idle' | 'correct' | 'wrong'>('idle');
  const [masteredIds, setMasteredIds] = useState<string[]>([]);
  const [roundMissedIds, setRoundMissedIds] = useState<string[]>([]);
  const [roundNumber, setRoundNumber] = useState(1);
  const [roundFinished, setRoundFinished] = useState(false);

  // Reset when activity or seed changes
  useEffect(() => {
    setActiveQueue(allQuestions);
    setCurrentIdx(0);
    setSelectedOption(null);
    setCheckedState('idle');
    setMasteredIds([]);
    setRoundMissedIds([]);
    setRoundNumber(1);
    setRoundFinished(false);
  }, [allQuestions]);

  const currentQuestion = activeQueue[currentIdx];
  const isRandomMode = activity.wordQuizSpec?.modo === 'atajos_aleatorios';

  const handleCheckAnswer = () => {
    if (!currentQuestion || !selectedOption) return;
    if (selectedOption === currentQuestion.correcta) {
      setCheckedState('correct');
      setMasteredIds((prev) =>
        prev.includes(currentQuestion.id) ? prev : [...prev, currentQuestion.id]
      );
    } else {
      setCheckedState('wrong');
      setRoundMissedIds((prev) =>
        prev.includes(currentQuestion.id) ? prev : [...prev, currentQuestion.id]
      );
    }
  };

  const buildReportAndSubmit = async (finalMastered: string[]) => {
    const items: CodeValidationItem[] = allQuestions.map((q, idx) => {
      const passed = finalMastered.includes(q.id);
      return {
        criterio: `Pregunta ${idx + 1}: ${q.pregunta}`,
        cumple: passed,
        detalle: passed
          ? 'Respondida correctamente.'
          : `Pendiente por corregir. Pista pedagógica: ${q.pista}`,
      };
    });

    const passedCount = items.filter((i) => i.cumple).length;
    const score =
      items.length > 0 ? Math.round((passedCount / items.length) * 100) : 0;

    const report: CodeValidationReport = {
      items,
      objectiveScore: score,
      allObjectivePass: passedCount === items.length && items.length > 0,
      extraNotes: [
        `Quiz interactivo de Word (${activity.id}) completado en ${roundNumber} ronda(s): ${passedCount}/${items.length} respuestas correctas.`,
      ],
    };

    const summary = `Quiz ${activity.id} (${activity.titulo}): ${passedCount} de ${items.length} preguntas correctas tras ${roundNumber} ronda(s).`;
    await onQuizSubmit(report, summary);
  };

  const handleNext = () => {
    if (!currentQuestion) return;
    const updatedMastered =
      checkedState === 'correct' && !masteredIds.includes(currentQuestion.id)
        ? [...masteredIds, currentQuestion.id]
        : masteredIds;

    const isLastInQueue = currentIdx >= activeQueue.length - 1;
    if (!isLastInQueue) {
      setCurrentIdx((prev) => prev + 1);
      setSelectedOption(null);
      setCheckedState('idle');
      return;
    }

    // End of round!
    const remainingMissed = allQuestions.filter((q) => !updatedMastered.includes(q.id));
    if (remainingMissed.length === 0) {
      // 100% mastered -> submit immediately to record progress & show ReviewResultPanel + confetti
      void buildReportAndSubmit(updatedMastered);
    } else {
      setRoundFinished(true);
    }
  };

  const handleRetryMissedOnly = () => {
    const missedQuestions = allQuestions.filter((q) => !masteredIds.includes(q.id));
    setActiveQueue(missedQuestions);
    setCurrentIdx(0);
    setSelectedOption(null);
    setCheckedState('idle');
    setRoundMissedIds([]);
    setRoundNumber((r) => r + 1);
    setRoundFinished(false);
  };

  const handleRegenerateRandomSet = () => {
    setSeed((s) => s + 1);
  };

  if (allQuestions.length === 0) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-6 text-sm text-slate-600">
        No hay preguntas configuradas para este cuestionario.
      </div>
    );
  }

  const totalMastered = masteredIds.length;
  const totalQuestions = allQuestions.length;
  const overallPct = Math.round((totalMastered / totalQuestions) * 100);

  return (
    <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      {/* Header bar with progress */}
      <div className="px-5 py-4 border-b border-slate-200 bg-slate-50/70 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="space-y-0.5">
            <p className="text-sm font-semibold text-slate-900">
              {roundNumber === 1
                ? isRandomMode
                  ? 'Quiz práctico de 10 atajos al azar'
                  : 'Cuestionario interactivo paso a paso'
                : `Ronda #${roundNumber} · Repitiendo solo las preguntas falladas`}
            </p>
            <p className="text-xs text-slate-500 tabular-nums">
              {totalMastered} de {totalQuestions} preguntas dominadas ({overallPct}%)
            </p>
          </div>

          {isRandomMode && (
            <button
              type="button"
              onClick={handleRegenerateRandomSet}
              disabled={submitting}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F4C5C] bg-[#EDF5F7] hover:bg-[#DDEBEF] rounded-lg transition-colors cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Nuevas 10 preguntas al azar
            </button>
          )}
        </div>

        <div className="w-full h-1.5 bg-slate-200 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              overallPct === 100 ? 'bg-emerald-600' : 'bg-[#0F4C5C]'
            }`}
            style={{ width: `${overallPct}%` }}
          />
        </div>
      </div>

      {/* Body: either Round Finished Summary (with Retry Missed Only) or Single Question View */}
      <div className="p-5 sm:p-6">
        {submitting ? (
          <div className="py-12 flex flex-col items-center justify-center gap-3 text-center">
            <Loader2 className="w-7 h-7 text-[#0F4C5C] animate-spin" />
            <p className="text-sm font-semibold text-slate-900">
              Registrando tu resultado y preparando comentario del tutor...
            </p>
            <p className="text-xs text-slate-500">Un segundo, por favor.</p>
          </div>
        ) : roundFinished ? (
          <div className="space-y-6">
            <div className="space-y-2">
              <p className="text-xs font-medium text-slate-500 tabular-nums">
                Fin de la ronda #{roundNumber}
              </p>
              <h3 className="font-display text-xl font-bold text-slate-900">
                Llevas {totalMastered} de {totalQuestions} respuestas correctas ({overallPct}%)
              </h3>
              <p className="text-sm text-slate-600 leading-relaxed">
                Para aprobar este nivel y desbloquear el siguiente necesitas llegar al 100%. No hace falta repetir las que ya respondiste bien: ahora puedes volver a intentar únicamente las{' '}
                <strong className="text-slate-900">
                  {totalQuestions - totalMastered} pregunta(s) que quedaron pendientes
                </strong>
                .
              </p>
            </div>

            {roundMissedIds.length > 0 && (
              <div className="bg-amber-50/70 border border-amber-200 rounded-lg p-4 space-y-2">
                <p className="text-xs font-semibold text-amber-900">
                  Preguntas pendientes por corregir en la próxima ronda:
                </p>
                <ul className="space-y-1.5 text-xs text-amber-950 list-disc pl-4">
                  {allQuestions
                    .filter((q) => !masteredIds.includes(q.id))
                    .map((q) => (
                      <li key={q.id}>{q.pregunta}</li>
                    ))}
                </ul>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <button
                type="button"
                onClick={handleRetryMissedOnly}
                className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] rounded-lg transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>
                  Reintentar solo las falladas ({totalQuestions - totalMastered})
                </span>
              </button>

              <button
                type="button"
                onClick={() => void buildReportAndSubmit(masteredIds)}
                className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors cursor-pointer"
              >
                <span>Guardar avance parcial</span>
              </button>
            </div>
          </div>
        ) : (
          currentQuestion && (
            <div className="space-y-6">
              <div className="flex items-center justify-between text-xs text-slate-500">
                <span className="font-mono font-semibold text-[#0F4C5C] tabular-nums">
                  Pregunta {currentIdx + 1} de {activeQueue.length}
                </span>
                <span>Selecciona una alternativa</span>
              </div>

              <h3 className="font-display text-lg sm:text-xl font-bold text-slate-900 leading-snug">
                {currentQuestion.pregunta}
              </h3>

              {/* Options */}
              <div className="space-y-2.5" role="radiogroup" aria-label="Alternativas">
                {currentQuestion.alternativas.map((alt) => {
                  const isSelected = selectedOption === alt.letra;
                  const isLocked = checkedState !== 'idle';

                  let cardClasses =
                    'border-slate-200 bg-white hover:border-[#0F4C5C]/50 text-slate-800';
                  if (isSelected && checkedState === 'idle') {
                    cardClasses =
                      'border-[#0F4C5C] bg-[#EDF5F7]/70 text-slate-900 ring-1 ring-[#0F4C5C]/25';
                  } else if (isSelected && checkedState === 'correct') {
                    cardClasses =
                      'border-emerald-500 bg-emerald-50 text-emerald-950 ring-1 ring-emerald-500/20';
                  } else if (isSelected && checkedState === 'wrong') {
                    cardClasses =
                      'border-red-400 bg-red-50 text-red-950 ring-1 ring-red-400/20';
                  }

                  return (
                    <button
                      key={alt.letra}
                      type="button"
                      disabled={isLocked}
                      onClick={() => setSelectedOption(alt.letra)}
                      className={`w-full text-left flex items-start gap-3.5 p-4 rounded-xl border transition-colors ${cardClasses} ${
                        isLocked ? 'cursor-default' : 'cursor-pointer'
                      }`}
                    >
                      <span
                        className={`w-7 h-7 rounded-md text-xs font-mono font-bold uppercase flex items-center justify-center shrink-0 mt-0.5 ${
                          isSelected && checkedState === 'correct'
                            ? 'bg-emerald-600 text-white'
                            : isSelected && checkedState === 'wrong'
                              ? 'bg-red-600 text-white'
                              : isSelected
                                ? 'bg-[#0F4C5C] text-white'
                                : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        {alt.letra}
                      </span>
                      <span className="text-sm sm:text-base leading-relaxed pt-0.5">
                        {alt.texto}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* Feedback after checking */}
              {checkedState === 'correct' && (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-sm text-emerald-900">
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">¡Respuesta correcta!</p>
                    <p className="text-xs text-emerald-800">
                      Esta pregunta ya quedó dominada. Sigue adelante.
                    </p>
                  </div>
                </div>
              )}

              {checkedState === 'wrong' && (
                <div className="flex items-start gap-3 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-950">
                  <XCircle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                  <div className="space-y-1.5">
                    <p className="font-semibold">Esa alternativa no corresponde todavía</p>
                    <div className="flex items-start gap-2 text-xs sm:text-sm text-slate-800 bg-white/80 border border-red-200/70 rounded-lg p-3">
                      <Lightbulb className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                      <p className="leading-relaxed">{currentQuestion.pista}</p>
                    </div>
                    <p className="text-xs text-red-800">
                      La volverás a responder en la ronda de corrección para llegar al 100%.
                    </p>
                  </div>
                </div>
              )}

              {/* Action buttons */}
              <div className="pt-2 flex items-center justify-end">
                {checkedState === 'idle' ? (
                  <button
                    type="button"
                    disabled={!selectedOption}
                    onClick={handleCheckAnswer}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] disabled:opacity-40 rounded-lg transition-colors cursor-pointer"
                  >
                    <span>Comprobar respuesta</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleNext}
                    className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] rounded-lg transition-colors cursor-pointer"
                  >
                    <span>
                      {currentIdx >= activeQueue.length - 1
                        ? 'Finalizar ronda'
                        : 'Siguiente pregunta'}
                    </span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </div>
          )
        )}
      </div>
    </div>
  );
}
