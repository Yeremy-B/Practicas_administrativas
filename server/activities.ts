import { createHmac, randomBytes, timingSafeEqual } from 'crypto';
import type { Activity, CodeValidationItem, CodeValidationReport } from '../src/types.ts';

/**
 * Catálogo oficial de actividades y utilidades para que el servidor nunca confíe
 * en el contenido de una actividad enviado por el navegador.
 *
 * - Actividades base (C1, E3, W5, ...): siempre se toman de actividades.json.
 * - Ejercicios generados por IA (`<base>_gen_<sufijo>`): el servidor los firma con
 *   HMAC-SHA256 al crearlos y solo los acepta de vuelta si la firma coincide.
 */

export const SIGNATURE_FIELD = 'firmaServidor' as const;

export class ActivityCatalog {
  private readonly byId: Map<string, Activity>;

  constructor(activities: Activity[]) {
    this.byId = new Map(activities.map((a) => [a.id, a]));
  }

  has(id: string): boolean {
    return this.byId.has(id);
  }

  get(id: string): Activity | undefined {
    const found = this.byId.get(id);
    // Copia profunda para que ninguna ruta pueda mutar el catálogo compartido.
    return found ? (structuredClone(found) as Activity) : undefined;
  }

  ids(): string[] {
    return [...this.byId.keys()];
  }

  /** `true` si el id es una actividad base o un id generado derivado de una actividad base. */
  isValidActivityId(id: unknown): id is string {
    if (typeof id !== 'string' || id.length > 64) return false;
    if (this.byId.has(id)) return true;
    return this.rootIdOf(id) !== null;
  }

  /** Devuelve el id de la actividad base (`E3_gen_abc` → `E3`) o null si no es válido. */
  rootIdOf(id: unknown): string | null {
    if (typeof id !== 'string' || id.length > 64) return null;
    if (this.byId.has(id)) return id;
    const match = id.match(/^([CEW]\d+)(_gen_[a-z0-9]+)+$/i);
    if (!match) return null;
    const root = match[1].toUpperCase();
    return this.byId.has(root) ? root : null;
  }
}

/** JSON con claves ordenadas, para que la firma no dependa del orden de las propiedades. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value) ?? 'null';
  }
  if (Array.isArray(value)) {
    return `[${value.map((v) => (v === undefined ? 'null' : canonicalJson(v))).join(',')}]`;
  }
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export class ActivitySigner {
  private readonly key: Buffer;

  constructor(secret: string) {
    if (!secret) throw new Error('Se requiere un secreto para firmar actividades.');
    this.key = Buffer.from(secret, 'utf-8');
  }

  /** Crea un firmador a partir de ACTIVITY_SIGNING_SECRET o, si falta, uno aleatorio por proceso. */
  static fromEnv(env: NodeJS.ProcessEnv = process.env): { signer: ActivitySigner; ephemeral: boolean } {
    const secret = env.ACTIVITY_SIGNING_SECRET?.trim();
    if (secret) return { signer: new ActivitySigner(secret), ephemeral: false };
    return { signer: new ActivitySigner(randomBytes(32).toString('hex')), ephemeral: true };
  }

  private digest(activity: Activity): string {
    const { [SIGNATURE_FIELD]: _ignored, ...unsigned } = activity;
    return createHmac('sha256', this.key).update(canonicalJson(unsigned)).digest('base64url');
  }

  sign(activity: Activity): Activity {
    const { [SIGNATURE_FIELD]: _ignored, ...unsigned } = activity;
    return { ...unsigned, [SIGNATURE_FIELD]: this.digest(unsigned) };
  }

  verify(activity: unknown): activity is Activity {
    if (!activity || typeof activity !== 'object' || Array.isArray(activity)) return false;
    const provided = (activity as { firmaServidor?: unknown })[SIGNATURE_FIELD];
    if (typeof provided !== 'string' || provided.length === 0) return false;
    const expected = Buffer.from(this.digest(activity as Activity));
    const actual = Buffer.from(provided);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }
}

export type ResolveResult =
  | { ok: true; activity: Activity }
  | { ok: false; status: number; error: string };

export const GENERATED_INVALID_ERROR =
  'Este ejercicio generado ya no es válido (por ejemplo, porque el servidor se reinició o fue modificado). Genera un ejercicio nuevo para continuar.';

/**
 * Determina qué actividad debe usar el servidor para una revisión:
 * la oficial del catálogo, o la generada solo si su firma es válida.
 */
export function resolveActivityForReview(
  submitted: unknown,
  catalog: ActivityCatalog,
  signer: ActivitySigner
): ResolveResult {
  if (!submitted || typeof submitted !== 'object' || Array.isArray(submitted)) {
    return { ok: false, status: 400, error: 'Faltan datos de la actividad.' };
  }
  const id = (submitted as { id?: unknown }).id;
  if (!catalog.isValidActivityId(id)) {
    return { ok: false, status: 400, error: 'El identificador de la actividad no es válido.' };
  }
  const official = catalog.get(id);
  if (official) return { ok: true, activity: official };

  if (!signer.verify(submitted)) {
    return { ok: false, status: 400, error: GENERATED_INVALID_ERROR };
  }
  const { [SIGNATURE_FIELD]: _sig, ...activity } = submitted;
  return { ok: true, activity };
}

// --- Límites del reporte de validación que llega del navegador ---------------

export const REPORT_LIMITS = {
  maxItems: 80,
  maxCriterio: 300,
  maxDetalle: 1200,
  maxNotes: 20,
  maxNote: 600,
  maxFailedCounts: 80,
} as const;

function clampText(value: unknown, max: number): string {
  return String(value ?? '').slice(0, max);
}

/**
 * Normaliza y acota el reporte de validación por código. Devuelve null si su forma no es válida.
 * (El reporte se calcula en el navegador; aquí solo se limita su tamaño y tipos antes de usarlo en el prompt.)
 */
export function sanitizeValidationReport(raw: unknown): CodeValidationReport | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Partial<Record<keyof CodeValidationReport, unknown>>;
  if (!Array.isArray(r.items) || r.items.length > REPORT_LIMITS.maxItems) return null;

  const items: CodeValidationItem[] = [];
  for (const it of r.items) {
    if (!it || typeof it !== 'object') return null;
    const item = it as Partial<Record<keyof CodeValidationItem, unknown>>;
    items.push({
      criterio: clampText(item.criterio, REPORT_LIMITS.maxCriterio),
      cumple: item.cumple === true,
      detalle: clampText(item.detalle, REPORT_LIMITS.maxDetalle),
    });
  }

  const score = Number(r.objectiveScore);
  const extraNotes = Array.isArray(r.extraNotes)
    ? r.extraNotes.slice(0, REPORT_LIMITS.maxNotes).map((n) => clampText(n, REPORT_LIMITS.maxNote))
    : [];

  return {
    items,
    objectiveScore: Number.isFinite(score) ? Math.max(0, Math.min(100, Math.round(score))) : 0,
    // Solo puede considerarse aprobado si hay criterios y todos cumplen.
    allObjectivePass: r.allObjectivePass === true && items.length > 0 && items.every((i) => i.cumple),
    extraNotes,
  };
}

export function sanitizeFailedCounts(raw: unknown): Record<string, number> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out: Record<string, number> = {};
  for (const [name, count] of Object.entries(raw as Record<string, unknown>).slice(0, REPORT_LIMITS.maxFailedCounts)) {
    const n = Number(count);
    if (Number.isInteger(n) && n >= 0) out[clampText(name, REPORT_LIMITS.maxCriterio)] = Math.min(n, 500);
  }
  return out;
}

export const DEFAULT_GEMINI_MODEL = 'gemini-4-hydrogen';

export function getGeminiModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}
