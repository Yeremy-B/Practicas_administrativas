import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CheckSquare,
  Download,
  Loader2,
  LogIn,
  Send,
  Sparkles,
  AlertTriangle,
} from 'lucide-react';
import type {
  Activity,
  CodeValidationReport,
  JournalRowInput,
  ParsedExcelWorkbook,
  ParsedWordDocument,
  RemuneracionesInput,
  TutorReviewResult,
} from '../types';
import { buildInitialGridFromActivity, evaluateExcelGrid } from '../lib/excelEngine';
import {
  validateClassification,
  validateExcelWorkbook,
  validateJournal,
  validateRemuneraciones,
  validateWordDocument,
} from '../lib/validators';
import { downloadActivityPdf } from '../lib/pdfExport';
import { auth } from '../lib/firebase';
import { AccountingWorkspace } from './workspaces/AccountingWorkspace';
import { ExcelWorkspace } from './workspaces/ExcelWorkspace';
import { WordWorkspace } from './workspaces/WordWorkspace';
import { WordQuizWorkspace } from './workspaces/WordQuizWorkspace';
import { ReviewResultPanel } from './ReviewResultPanel';

interface ActivityWorkspaceViewProps {
  activity: Activity;
  planDeCuentas: string[];
  attemptCount: number;
  failedCriterionCounts: Record<string, number>;
  hasNextLevel: boolean;
  nextLevelTitle?: string;
  isSignedIn: boolean;
  authLoading: boolean;
  onSignIn: () => void;
  onBackToMap: () => void;
  onGoToNextLevel: () => void;
  onActivityReplaced: (newActivity: Activity) => void;
  onReviewCompleted: (
    activity: Activity,
    result: TutorReviewResult,
    attemptNumber: number
  ) => Promise<void>;
}

function createInitialJournalRows(): JournalRowInput[] {
  return Array.from({ length: 8 }, (_, i) => ({
    id: `init_${i}_${Date.now()}`,
    fecha: '',
    cuenta: '',
    glosa: '',
    debe: '',
    haber: '',
  }));
}

export function ActivityWorkspaceView({
  activity,
  planDeCuentas,
  attemptCount,
  failedCriterionCounts,
  hasNextLevel,
  nextLevelTitle,
  isSignedIn,
  authLoading,
  onSignIn,
  onBackToMap,
  onGoToNextLevel,
  onActivityReplaced,
  onReviewCompleted,
}: ActivityWorkspaceViewProps) {
  const [mobileTab, setMobileTab] = useState<'instrucciones' | 'trabajo'>('instrucciones');

  // Module-specific workspace state
  const [classificationAnswers, setClassificationAnswers] = useState<Record<string, string>>({});
  const [journalRows, setJournalRows] = useState<JournalRowInput[]>(createInitialJournalRows);
  const [remuneracionesInput, setRemuneracionesInput] = useState<RemuneracionesInput>({
    workerRates: {},
    workerDiscounts: {},
    afpTotals: {},
  });

  const [excelMode, setExcelMode] = useState<'grid' | 'xlsx'>(
    activity.tipo === 'excel_tabla_dinamica' ? 'xlsx' : 'grid'
  );
  const [excelGrid, setExcelGrid] = useState<Record<string, string>>(() =>
    buildInitialGridFromActivity(activity)
  );
  const [uploadedWorkbook, setUploadedWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [wordDoc, setWordDoc] = useState<ParsedWordDocument | null>(null);

  // Review & generation state
  const [reviewing, setReviewing] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [authRequiredNotice, setAuthRequiredNotice] = useState(false);
  const [reviewResult, setReviewResult] = useState<TutorReviewResult | null>(null);
  const [lastAttemptNumber, setLastAttemptNumber] = useState<number>(attemptCount);
  const [generatingNew, setGeneratingNew] = useState(false);

  // Reset workspace when switching activity or generating a new practice exercise
  useEffect(() => {
    setClassificationAnswers({});
    setJournalRows(createInitialJournalRows());
    setRemuneracionesInput({ workerRates: {}, workerDiscounts: {}, afpTotals: {} });
    setExcelGrid(buildInitialGridFromActivity(activity));
    setExcelMode(activity.tipo === 'excel_tabla_dinamica' ? 'xlsx' : 'grid');
    setUploadedWorkbook(null);
    setWordDoc(null);
    setReviewResult(null);
    setReviewError(null);
    setAuthRequiredNotice(false);
    setMobileTab('instrucciones');
  }, [activity.id]);

  // Clear 401 prompt automatically once user signs in
  useEffect(() => {
    if (isSignedIn) {
      setAuthRequiredNotice(false);
    }
  }, [isSignedIn]);

  const handleGenerateNewExercise = async () => {
    const currentUser = auth.currentUser;
    if (!isSignedIn || !currentUser) {
      setAuthRequiredNotice(true);
      return;
    }

    setGeneratingNew(true);
    setReviewError(null);
    setAuthRequiredNotice(false);
    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/generate-exercise', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ baseActivityId: activity.id }),
      });
      if (resp.status === 401) {
        setAuthRequiredNotice(true);
        return;
      }
      if (!resp.ok) {
        const errBody = await resp.json().catch(() => ({}));
        throw new Error(errBody.error || 'No se pudo generar un nuevo ejercicio.');
      }
      const newAct = (await resp.json()) as Activity;
      onActivityReplaced(newAct);
    } catch (err) {
      setReviewError(
        err instanceof Error ? err.message : 'Error al generar un nuevo ejercicio con Gemini.'
      );
    } finally {
      setGeneratingNew(false);
    }
  };

  const submitToTutor = async (
    validationReport: CodeValidationReport,
    studentWorkSummary: string
  ) => {
    const nextAttemptNum = attemptCount + 1;
    const currentUser = auth.currentUser;

    // Exception: Word quizzes (W0, W9) are graded by code and work without sign-in
    if (activity.tipo === 'word_quiz' && (!isSignedIn || !currentUser)) {
      const passedCount = validationReport.items.filter((i) => i.cumple).length;
      const totalCount = validationReport.items.length;
      const approved = Boolean(validationReport.allObjectivePass);
      const score = approved ? 100 : validationReport.objectiveScore;

      const localQuizResult: TutorReviewResult = {
        puntaje: score,
        aprobado: approved,
        criterios: validationReport.items.map((item) => ({
          nombre: item.criterio,
          cumple: item.cumple,
          pista: item.cumple
            ? '¡Excelente! Respondiste esta pregunta correctamente.'
            : item.detalle.replace(/^Pendiente por corregir\.\s*Pista pedagógica:\s*/i, ''),
        })),
        comentario_general: approved
          ? '¡Excelente trabajo! Respondiste todas las preguntas correctamente y desbloqueaste el siguiente nivel.'
          : `Llevas ${passedCount} de ${totalCount} preguntas dominadas. Revisa las pistas y vuelve a intentarlo hasta lograr el 100%.`,
      };

      setLastAttemptNumber(nextAttemptNum);
      setReviewResult(localQuizResult);
      await onReviewCompleted(activity, localQuizResult, nextAttemptNum);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }

    if (!isSignedIn || !currentUser) {
      setAuthRequiredNotice(true);
      return;
    }

    setReviewing(true);
    setReviewError(null);
    setAuthRequiredNotice(false);
    try {
      const idToken = await currentUser.getIdToken();
      const resp = await fetch('/api/review', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          activity,
          validationReport,
          studentWorkSummary,
          attemptNumber: nextAttemptNum,
          failedCriterionCounts,
        }),
      });

      if (resp.status === 401) {
        setAuthRequiredNotice(true);
        return;
      }

      if (!resp.ok) {
        const errData = await resp.json().catch(() => ({}));
        throw new Error(errData.error || 'Error al consultar al tutor IA.');
      }

      const result = (await resp.json()) as TutorReviewResult;
      setLastAttemptNumber(nextAttemptNum);
      setReviewResult(result);
      await onReviewCompleted(activity, result, nextAttemptNum);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    } catch (err) {
      setReviewError(
        err instanceof Error
          ? err.message
          : 'No pudimos conectar con el tutor IA. Intenta nuevamente.'
      );
    } finally {
      setReviewing(false);
    }
  };

  const handleReviewSubmit = async () => {
    setReviewError(null);
    let validationReport: CodeValidationReport;
    let studentWorkSummary = '';

    // Step 1: Deterministic JavaScript code validation BEFORE calling Gemini AI
    if (activity.modulo === 'contabilidad') {
      if (activity.tipo === 'clasificacion' || activity.tipo === 'naturaleza') {
        validationReport = validateClassification(activity, classificationAnswers);
        studentWorkSummary = Object.entries(classificationAnswers)
          .map(([k, v]) => `${k}: ${v}`)
          .join('\n');
        if (!studentWorkSummary) studentWorkSummary = 'El alumno aún no seleccionó ninguna cuenta.';
      } else if (activity.tipo === 'libro_diario') {
        validationReport = validateJournal(activity, journalRows);
        studentWorkSummary = journalRows
          .filter((r) => r.cuenta || r.debe || r.haber || r.glosa)
          .map(
            (r, i) =>
              `Fila ${i + 1}: Fecha="${r.fecha}" | Cuenta="${r.cuenta}" | Glosa="${r.glosa}" | Debe=${r.debe || 0} | Haber=${r.haber || 0}`
          )
          .join('\n');
        if (!studentWorkSummary) studentWorkSummary = 'Libro diario vacío.';
      } else {
        validationReport = validateRemuneraciones(activity, remuneracionesInput);
        studentWorkSummary = JSON.stringify(remuneracionesInput);
      }
    } else if (activity.modulo === 'excel') {
      let wbToValidate: ParsedExcelWorkbook;
      if (excelMode === 'xlsx') {
        if (!uploadedWorkbook) {
          setReviewError('Primero sube tu archivo .xlsx terminado o cambia a «Hoja interactiva aquí».');
          return;
        }
        wbToValidate = uploadedWorkbook;
      } else {
        const evaluated = evaluateExcelGrid(excelGrid);
        wbToValidate = {
          source: 'grid',
          cells: evaluated,
        };
      }
      validationReport = validateExcelWorkbook(activity, wbToValidate);
      studentWorkSummary = (activity.excelSpec?.targetCells ?? [])
        .map((tc) => {
          const c = wbToValidate.cells[tc.cell.toUpperCase()];
          return `${tc.cell} (${tc.label}): entrada="${c?.rawInput || 'vacío'}", valor=${c?.value ?? 'vacío'}`;
        })
        .join('\n');
    } else {
      if (!wordDoc) {
        setReviewError('Primero sube tu documento Word (.docx) para poder revisarlo.');
        return;
      }
      validationReport = validateWordDocument(activity, wordDoc);
      const pageMeta = `Hoja: ${wordDoc.page.widthCm ?? '?'}x${wordDoc.page.heightCm ?? '?'} cm (${wordDoc.page.orientation}), Márgenes cm: Sup=${wordDoc.page.marginTopCm ?? '?'} Inf=${wordDoc.page.marginBottomCm ?? '?'} Izq=${wordDoc.page.marginLeftCm ?? '?'} Der=${wordDoc.page.marginRightCm ?? '?'}`;
      const cleanMeta = `Auditoría ¶: vacíos=${wordDoc.cleanup.emptyParagraphsBetweenContent}, doblesEsp=${wordDoc.cleanup.paragraphsWithDoubleSpaces}, espInicio=${wordDoc.cleanup.paragraphsWithLeadingSpaces}, tabInicio=${wordDoc.cleanup.paragraphsWithLeadingTabs}`;
      studentWorkSummary = [
        `Archivo: ${wordDoc.fileName}`,
        pageMeta,
        cleanMeta,
        `Tablas detectadas: ${wordDoc.tables.length}`,
        `Texto extraído del documento:\n${wordDoc.plainText.slice(0, 4500)}`,
      ].join('\n');
    }

    await submitToTutor(validationReport, studentWorkSummary);
  };

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Top breadcrumb + secondary tools */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <button
          type="button"
          onClick={onBackToMap}
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-[#0F4C5C] transition-colors cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" />
          Volver al mapa de niveles
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => downloadActivityPdf(activity)}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:border-slate-300 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5 text-slate-500" />
            {activity.modulo === 'word'
              ? 'Descargar instrucciones en PDF'
              : 'Descargar actividad en PDF'}
          </button>

          <button
            type="button"
            disabled={generatingNew || !isSignedIn}
            title={
              !isSignedIn
                ? 'Inicia sesión con Google para generar un nuevo ejercicio con IA'
                : undefined
            }
            onClick={() => void handleGenerateNewExercise()}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#0F4C5C] bg-[#EDF5F7] hover:bg-[#DDEBEF] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap cursor-pointer"
          >
            {generatingNew ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>{generatingNew ? 'Generando...' : 'Practicar con un ejercicio nuevo'}</span>
          </button>
        </div>
      </div>

      {/* Review Result Screen (when active) */}
      {reviewResult ? (
        <ReviewResultPanel
          result={reviewResult}
          attemptNumber={lastAttemptNumber}
          moduleId={activity.modulo}
          hasNextLevel={hasNextLevel}
          nextLevelTitle={nextLevelTitle}
          isSignedIn={isSignedIn}
          authLoading={authLoading}
          onSignIn={onSignIn}
          onRetry={() => {
            setReviewResult(null);
            setMobileTab('trabajo');
          }}
          onNextLevel={onGoToNextLevel}
          onGenerateNew={() => void handleGenerateNewExercise()}
          generatingNew={generatingNew}
        />
      ) : (
        <>
          {/* Mobile Tabs (< lg) */}
          <div className="lg:hidden grid grid-cols-2 gap-1 p-1 bg-slate-200/70 rounded-lg">
            <button
              type="button"
              onClick={() => setMobileTab('instrucciones')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mobileTab === 'instrucciones'
                  ? 'bg-white text-[#0F4C5C] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              Teoría y enunciado
            </button>
            <button
              type="button"
              onClick={() => setMobileTab('trabajo')}
              className={`inline-flex items-center justify-center gap-1.5 py-2 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                mobileTab === 'trabajo'
                  ? 'bg-white text-[#0F4C5C] shadow-xs'
                  : 'text-slate-600'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Área de trabajo
            </button>
          </div>

          {/* Two-Column Split Workspace */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Left Column: Theory, Objective, Statement & Data */}
            <aside
              className={`lg:col-span-4 space-y-5 ${
                mobileTab === 'instrucciones' ? 'block' : 'hidden lg:block'
              }`}
            >
              <div className="bg-white border border-slate-200 rounded-xl p-5 sm:p-6 space-y-5">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-x-2 text-xs text-slate-500">
                    <span className="font-mono font-semibold text-[#0F4C5C]">
                      {activity.baseId || activity.id}
                    </span>
                    {activity.tiempoEstimado && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">{activity.tiempoEstimado}</span>
                      </>
                    )}
                    {activity.opcional && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#0F4C5C] font-medium">Opcional</span>
                      </>
                    )}
                    {activity.isGenerated && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#0F4C5C] font-medium">Ejercicio de práctica nuevo</span>
                      </>
                    )}
                    {attemptCount > 0 && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">Intentos previos: {attemptCount}</span>
                      </>
                    )}
                  </div>
                  <h1 className="font-display text-xl font-bold text-slate-900 leading-snug">
                    {activity.titulo}
                  </h1>
                </div>

                <div className="space-y-1.5 pt-3 border-t border-slate-100">
                  <h2 className="text-xs font-semibold text-slate-500">Objetivo</h2>
                  <p className="text-sm text-slate-700 leading-relaxed">{activity.objetivo}</p>
                </div>

                {activity.contextoLaboral && (
                  <div className="space-y-1.5 bg-slate-50 border border-slate-200 rounded-lg p-4">
                    <h2 className="text-xs font-semibold text-slate-700">Contexto laboral</h2>
                    <p className="text-sm text-slate-700 leading-relaxed">{activity.contextoLaboral}</p>
                  </div>
                )}

                <div className="space-y-1.5 bg-[#EDF5F7]/60 border border-[#0F4C5C]/15 rounded-lg p-4">
                  <h2 className="text-xs font-semibold text-[#0F4C5C]">Explicación clave (teoría)</h2>
                  <p className="text-sm text-slate-800 leading-relaxed">{activity.teoria}</p>
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <h2 className="text-xs font-semibold text-slate-500">Enunciado del caso</h2>
                  <p className="text-sm text-slate-800 leading-relaxed">{activity.enunciado}</p>

                  {activity.textoBase && (
                    <div className="space-y-1.5 pt-1">
                      <p className="text-xs font-semibold text-slate-600">
                        Texto base en bruto (transcribe y corrige en Word):
                      </p>
                      <pre className="whitespace-pre-wrap font-mono text-xs text-slate-800 bg-slate-50 border border-slate-200 rounded-lg p-3.5 leading-relaxed select-all">
                        {activity.textoBase}
                      </pre>
                    </div>
                  )}

                  {activity.instrucciones && activity.instrucciones.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-xs font-semibold text-slate-600">Instrucciones paso a paso:</p>
                      <ol className="space-y-1.5 text-xs sm:text-sm text-slate-700 list-decimal pl-5 leading-relaxed">
                        {activity.instrucciones.map((step, idx) => (
                          <li key={idx}>{step}</li>
                        ))}
                      </ol>
                    </div>
                  )}

                  {activity.atajosUtiles && activity.atajosUtiles.length > 0 && (
                    <div className="pt-2 space-y-2">
                      <p className="text-xs font-semibold text-slate-600">Atajos útiles (Word en español):</p>
                      <dl className="grid grid-cols-1 gap-1.5 text-xs bg-slate-50 border border-slate-200/80 rounded-lg p-3">
                        {activity.atajosUtiles.map((sc, idx) => (
                          <div key={idx} className="flex items-center justify-between gap-2">
                            <dt className="text-slate-700">{sc.accion}</dt>
                            <dd className="font-mono font-semibold text-[#0F4C5C] shrink-0">
                              {sc.atajo}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  {activity.hechosEconomicos && activity.hechosEconomicos.length > 0 && (
                    <ol className="space-y-2 pt-2">
                      {activity.hechosEconomicos.map((ev, i) => (
                        <li
                          key={i}
                          className="text-sm text-slate-700 bg-slate-50 border border-slate-200/70 rounded-lg p-3 leading-relaxed"
                        >
                          <span className="font-mono text-xs font-semibold text-[#0F4C5C] mr-2">
                            {ev.fecha}
                          </span>
                          {ev.descripcion}
                        </li>
                      ))}
                    </ol>
                  )}

                  {activity.wordSpec && (
                    <div className="pt-2 space-y-1.5">
                      <p className="text-xs font-semibold text-slate-600">Elementos que debe incluir tu documento:</p>
                      <ul className="space-y-1 text-xs text-slate-700 list-disc pl-4">
                        <li>Extensión mínima sugerida: {activity.wordSpec.minWords} palabras</li>
                        {activity.wordSpec.requireH1AndH2 && (
                          <li>Aplicar estilos de Word: Título 1 y Título 2</li>
                        )}
                        {!activity.wordSpec.requireH1AndH2 && activity.wordSpec.minHeadings > 0 && (
                          <li>Aplicar estilo de Título en el encabezado</li>
                        )}
                        {activity.wordSpec.requireBold && <li>Usar negrita en campos y encabezados clave</li>}
                        {activity.wordSpec.requireList && <li>Incluir al menos una lista con viñetas o numeración</li>}
                        {activity.wordSpec.requireTable && <li>Insertar una tabla bien estructurada</li>}
                        {activity.wordSpec.seccionesRequeridas.map((s) => (
                          <li key={s.nombre}>{s.nombre}</li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>

                <div className="lg:hidden pt-2">
                  <button
                    type="button"
                    onClick={() => setMobileTab('trabajo')}
                    className="w-full py-2.5 px-4 text-sm font-semibold text-white bg-[#0F4C5C] rounded-lg cursor-pointer"
                  >
                    Ir al área de trabajo
                  </button>
                </div>
              </div>
            </aside>

            {/* Right Column: Interactive Workspace */}
            <section
              className={`lg:col-span-8 space-y-5 ${
                mobileTab === 'trabajo' ? 'block' : 'hidden lg:block'
              }`}
            >
              {activity.modulo === 'contabilidad' && (
                <AccountingWorkspace
                  activity={activity}
                  planDeCuentas={planDeCuentas}
                  classificationAnswers={classificationAnswers}
                  onClassificationChange={setClassificationAnswers}
                  journalRows={journalRows}
                  onJournalRowsChange={setJournalRows}
                  remuneracionesInput={remuneracionesInput}
                  onRemuneracionesChange={setRemuneracionesInput}
                />
              )}

              {activity.modulo === 'excel' && (
                <ExcelWorkspace
                  activity={activity}
                  mode={excelMode}
                  onModeChange={setExcelMode}
                  gridData={excelGrid}
                  onGridDataChange={setExcelGrid}
                  uploadedWorkbook={uploadedWorkbook}
                  onUploadedWorkbookChange={setUploadedWorkbook}
                />
              )}

              {activity.modulo === 'word' && activity.tipo === 'word_quiz' && (
                <WordQuizWorkspace
                  activity={activity}
                  submitting={reviewing}
                  onQuizSubmit={submitToTutor}
                />
              )}

              {activity.modulo === 'word' && activity.tipo !== 'word_quiz' && (
                <WordWorkspace
                  activity={activity}
                  wordDoc={wordDoc}
                  onWordDocChange={setWordDoc}
                />
              )}

              {reviewError && (
                <div className="flex items-start gap-2.5 p-4 rounded-xl bg-red-50 border border-red-200 text-sm text-red-800">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                  <p>{reviewError}</p>
                </div>
              )}

              {/* Sign-in required banner when logged out (for AI-reviewed activities) or after a 401 */}
              {((!isSignedIn && activity.tipo !== 'word_quiz') || authRequiredNotice) && (
                <div className="bg-[#EDF5F7]/80 border border-[#0F4C5C]/25 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-0.5 text-sm">
                    <p className="font-semibold text-slate-900">
                      Inicia sesión con Google para que el tutor IA revise tu trabajo.
                    </p>
                    <p className="text-xs text-slate-600">
                      Tu cuenta también guarda tu progreso y desbloqueos en la nube.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={onSignIn}
                    className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>{authLoading ? 'Conectando...' : 'Iniciar sesión con Google'}</span>
                  </button>
                </div>
              )}

              {/* Submit / Review Action Bar (hidden for interactive word_quiz which submits on round end) */}
              {activity.tipo !== 'word_quiz' && (
                <div className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="text-xs text-slate-600 space-y-0.5">
                    <p className="font-semibold text-slate-900 text-sm">
                      ¿Terminaste tu trabajo?
                    </p>
                    <p className="tabular-nums">
                      {!isSignedIn
                        ? 'Inicia sesión con Google para habilitar la revisión con el tutor IA.'
                        : attemptCount === 0
                          ? activity.modulo === 'word'
                            ? 'Inspeccionaremos tu archivo .docx real y el tutor IA te entregará pistas personalizadas.'
                            : 'Validaremos tus cálculos y el tutor IA te entregará pistas personalizadas.'
                          : `Próximo intento: #${attemptCount + 1}. Corrige según las pistas anteriores y vuelve a revisar.`}
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={reviewing || !isSignedIn}
                    onClick={() => void handleReviewSubmit()}
                    className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] disabled:opacity-50 disabled:cursor-not-allowed rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {reviewing ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Revisando tu trabajo...</span>
                      </>
                    ) : (
                      <>
                        <Send className="w-4 h-4" />
                        <span>Revisar mi trabajo</span>
                      </>
                    )}
                  </button>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </main>
  );
}
