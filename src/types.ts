export type ModuleId = 'contabilidad' | 'excel' | 'word';

export type ActivityType =
  | 'clasificacion'
  | 'naturaleza'
  | 'libro_diario'
  | 'remuneraciones'
  | 'excel_hoja'
  | 'excel_tabla_dinamica'
  | 'word_docx'
  | 'word_quiz';

export interface AccountItem {
  nombre: string;
  esperado: string;
  grupo?: string;
}

export interface JournalEvent {
  fecha: string;
  descripcion: string;
}

export interface ExpectedJournalLine {
  cuentasAceptadas: string[];
  debe: number;
  haber: number;
}

export interface ExpectedJournalEntry {
  fecha: string;
  descripcion: string;
  lineas: ExpectedJournalLine[];
}

export interface AfpRate {
  afp: string;
  tasa: number;
}

export interface WorkerAfpRow {
  nombre: string;
  cargo: string;
  sueldoBase: number;
  afp: string;
  tasaEsperada: number;
  descuentoEsperado: number;
}

export interface ExcelTargetCell {
  cell: string;
  expected: number | string;
  tolerance?: number;
  requireFormula?: boolean;
  requiredFunctions?: string[];
  requireCellRef?: string[];
  requireExactLookup?: boolean;
  label: string;
}

export interface ExcelSpec {
  sheetName: string;
  headers: string[];
  rows: (string | number)[][];
  targetCells: ExcelTargetCell[];
  expectedSummaryByCargo?: Record<string, number>;
}

export interface WordSectionRule {
  nombre: string;
  keywords: string[];
}

export interface WordSpec {
  minWords: number;
  requireBold: boolean;
  minHeadings: number;
  requireH1AndH2?: boolean;
  requireList: boolean;
  requireTable: boolean;
  minTableRows?: number;
  seccionesRequeridas: WordSectionRule[];
}

export interface QuizQuestion {
  id: string;
  pregunta: string;
  alternativas: { letra: 'a' | 'b' | 'c' | 'd'; texto: string }[];
  correcta: 'a' | 'b' | 'c' | 'd';
  pista: string;
}

export interface ShortcutItem {
  accion: string;
  atajo: string;
}

export interface WordQuizSpec {
  modo: 'fijo' | 'atajos_aleatorios';
  cantidadPreguntas?: number;
  preguntas?: QuizQuestion[];
  bancoAtajos?: ShortcutItem[];
}

export interface WordDocxSpec {
  validationKey: 'W1' | 'W2' | 'W3' | 'W4' | 'W5' | 'W6' | 'W7' | 'W8' | 'custom';
  templateId?: 'W1' | 'W3' | 'W6' | 'W7' | 'custom';
  templateFileName?: string;
  templateParagraphs?: string[];
  requireCarta?: boolean;
  requireMarginsNormal?: boolean;
  requireCleanliness?: boolean;
  aiRubricNotes?: string[];
}

export interface Activity {
  id: string;
  baseId?: string;
  isGenerated?: boolean;
  /** Firma HMAC del servidor para ejercicios generados por IA (no modificar en el cliente). */
  firmaServidor?: string;
  opcional?: boolean;
  modulo: ModuleId;
  orden: number;
  tipo: ActivityType;
  titulo: string;
  objetivo: string;
  tiempoEstimado?: string;
  teoria: string;
  enunciado: string;
  contextoLaboral?: string;
  textoBase?: string;
  instrucciones?: string[];
  atajosUtiles?: ShortcutItem[];
  rubrica: string[];
  // Contabilidad fields
  opcionesClasificacion?: string[];
  cuentas?: AccountItem[];
  hechosEconomicos?: JournalEvent[];
  asientosEsperados?: ExpectedJournalEntry[];
  tasasAfp?: AfpRate[];
  trabajadores?: WorkerAfpRow[];
  totalesAfpEsperados?: Record<string, number>;
  // Excel fields
  funcionesRequeridas?: string[];
  excelSpec?: ExcelSpec;
  // Word fields
  wordSpec?: WordSpec;
  wordQuizSpec?: WordQuizSpec;
  wordDocxSpec?: WordDocxSpec;
}

export interface JournalRowInput {
  id: string;
  fecha: string;
  cuenta: string;
  glosa: string;
  debe: string;
  haber: string;
}

export interface RemuneracionesInput {
  workerRates: Record<string, string>;
  workerDiscounts: Record<string, string>;
  afpTotals: Record<string, string>;
}

export interface ParsedExcelCell {
  rawInput: string;
  formula?: string;
  value: string | number | null;
}

export interface ParsedExcelWorkbook {
  source: 'grid' | 'xlsx';
  fileName?: string;
  cells: Record<string, ParsedExcelCell>;
  hasExcelTable?: boolean;
  sheetNames?: string[];
  allTextAndNumbers?: (string | number)[];
}

export interface DocxRunInfo {
  text: string;
  font: string | null;
  sz: number | null; // half-points (22 = 11pt)
  color: string | null; // uppercase hex without '#'
  bold: boolean;
  italic: boolean;
  underline: boolean;
  highlight: string | null;
  caps: boolean;
  hasDirectFormatting: boolean;
  hasTab: boolean;
}

export interface DocxParagraphInfo {
  index: number;
  text: string;
  trimmedText: string;
  isEmpty: boolean;
  inTable: boolean;
  styleId: string | null;
  styleName: string | null;
  canonicalStyle: 'Normal' | 'Heading1' | 'Heading2' | 'Other';
  jc: 'left' | 'center' | 'right' | 'both' | null;
  line: number | null;
  lineRule: string | null;
  before: number | null; // twips
  after: number | null; // twips
  firstLine: number | null; // twips
  hanging: number | null; // twips
  leftInd: number | null; // twips
  numId: string | null;
  numFmt: string | null; // 'decimal' | 'bullet' | etc.
  startsWithTab: boolean;
  startsWithSpaces: boolean;
  hasDoubleSpaces: boolean;
  runs: DocxRunInfo[];
  effectiveFont: string | null;
  effectiveSz: number | null;
  effectiveColor: string | null;
  allRunsBold: boolean;
  allRunsItalic: boolean;
  anyRunBold: boolean;
  anyRunUnderline: boolean;
  hasDirectRunFormatOverride: boolean;
}

export interface DocxStyleResolved {
  styleId: string;
  name: string;
  font: string | null;
  sz: number | null;
  color: string | null;
  bold: boolean | null;
  italic: boolean | null;
  jc: 'left' | 'center' | 'right' | 'both' | null;
  line: number | null;
  before: number | null;
  after: number | null;
  firstLine: number | null;
  hanging: number | null;
}

export interface DocxTableCellInfo {
  text: string;
  shadingFill: string | null;
  jc: 'left' | 'center' | 'right' | 'both' | null;
}

export interface DocxTableInfo {
  rows: DocxTableCellInfo[][];
}

export interface ParsedWordDocument {
  fileName: string;
  plainText: string;
  page: {
    widthTwips: number | null;
    heightTwips: number | null;
    widthCm: number | null;
    heightCm: number | null;
    orientation: 'portrait' | 'landscape';
    marginTopCm: number | null;
    marginBottomCm: number | null;
    marginLeftCm: number | null;
    marginRightCm: number | null;
  };
  styles: {
    normal: DocxStyleResolved | null;
    heading1: DocxStyleResolved | null;
    heading2: DocxStyleResolved | null;
  };
  paragraphs: DocxParagraphInfo[];
  tables: DocxTableInfo[];
  cleanup: {
    emptyParagraphsBetweenContent: number;
    paragraphsWithDoubleSpaces: number;
    paragraphsWithLeadingSpaces: number;
    paragraphsWithLeadingTabs: number;
  };
}

export interface CodeValidationItem {
  criterio: string;
  cumple: boolean;
  detalle: string;
}

export interface CodeValidationReport {
  items: CodeValidationItem[];
  objectiveScore: number;
  allObjectivePass: boolean;
  extraNotes: string[];
}

export interface TutorCriterionResult {
  nombre: string;
  cumple: boolean;
  pista: string;
}

export interface TutorReviewResult {
  puntaje: number;
  aprobado: boolean;
  criterios: TutorCriterionResult[];
  comentario_general: string;
}

export interface AttemptRecord {
  id: string;
  activityId: string;
  activityTitle: string;
  module: ModuleId;
  attemptNumber: number;
  score: number;
  approved: boolean;
  feedback: string;
  failedCriteriaCount: number;
  createdAtIso: string;
}

export interface LocalProgressState {
  unlockedLevels: string[];
  completedLevels: string[];
  attempts: AttemptRecord[];
  failedCriterionCounts: Record<string, Record<string, number>>;
}
