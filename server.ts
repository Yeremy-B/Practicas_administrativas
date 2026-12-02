import 'dotenv/config';
import express from 'express';
import rateLimit from 'express-rate-limit';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import type { Activity, TutorReviewResult } from './src/types.ts';
import {
  ActivityCatalog,
  ActivitySigner,
  getGeminiModel,
  resolveActivityForReview,
  sanitizeFailedCounts,
  sanitizeValidationReport,
} from './server/activities.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const firebaseConfigPath = path.resolve(__dirname, 'firebase-applet-config.json');
const firebaseConfig = JSON.parse(fs.readFileSync(firebaseConfigPath, 'utf-8')) as {
  projectId?: string;
};
if (!firebaseConfig.projectId) {
  throw new Error('Falta projectId en firebase-applet-config.json.');
}

const firebaseAdminApp = getApps().length
  ? getApp()
  : initializeApp({ projectId: firebaseConfig.projectId });
const adminAuth = getAuth(firebaseAdminApp);

interface AuthenticatedRequest extends express.Request {
  uid?: string;
}

const AUTH_REQUIRED_ERROR = 'Debes iniciar sesión con Google para usar el tutor IA.';

const actividadesPath = path.resolve(__dirname, 'actividades.json');
const actividadesData = JSON.parse(fs.readFileSync(actividadesPath, 'utf-8')) as { actividades: Activity[] };
const catalog = new ActivityCatalog(actividadesData.actividades);

const { signer: activitySigner, ephemeral: ephemeralSigningSecret } = ActivitySigner.fromEnv();
if (ephemeralSigningSecret) {
  console.warn(
    'ACTIVITY_SIGNING_SECRET no está configurada: se usará un secreto temporal. ' +
      'Los ejercicios generados dejarán de ser válidos cuando el servidor se reinicie.'
  );
}

async function requireAuth(
  req: AuthenticatedRequest,
  res: express.Response,
  next: express.NextFunction
): Promise<void> {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: AUTH_REQUIRED_ERROR });
    return;
  }

  const token = authHeader.slice('Bearer '.length).trim();
  if (!token) {
    res.status(401).json({ error: AUTH_REQUIRED_ERROR });
    return;
  }

  try {
    const decoded = await adminAuth.verifyIdToken(token);
    req.uid = decoded.uid;
    next();
  } catch {
    res.status(401).json({ error: AUTH_REQUIRED_ERROR });
  }
}

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '4mb' }));

const aiRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-8',
  legacyHeaders: false,
  keyGenerator: (req) => {
    const uid = (req as AuthenticatedRequest).uid;
    return uid ? `uid:${uid}` : 'anonymous';
  },
  message: {
    error:
      'Has superado el límite de solicitudes al tutor IA (30 cada 15 minutos). Espera unos minutos e intenta nuevamente.',
  },
});

const MODEL_NAME = getGeminiModel();

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY no está configurada en el servidor.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const TUTOR_SYSTEM_INSTRUCTION = `Eres un tutor experto en contabilidad chilena, Excel y Word, amable y motivador.
Revisas el trabajo de un alumno contra una rúbrica.

REGLAS ESTRICTAS:
- NUNCA entregues la respuesta correcta, el valor exacto, la cuenta correcta
  ni la fórmula completa.
- Para cada error da UNA pista que guíe al alumno a descubrirlo por sí mismo:
  hazle una pregunta, recuérdale un concepto o dile dónde mirar.
- Si el error es de concepto, recuerda la regla general (ej: "el patrimonio
  representa lo que la empresa debe a sus dueños"), no el caso puntual.
- Reconoce lo que está bien hecho.
- Considera los resultados de la validación por código como verdaderos.
  No los contradigas.
- Responde solo en el JSON pedido. Español de Chile, lenguaje simple.`;

const GOOD_BAD_HINTS_GUIDE = `
GUÍA DE REFERENCIA DE PISTAS (OBLIGATORIO SEGUIR ESTE ESTILO):
1. Error: Clasificó "Capital Social" como Activo
   - MAL (prohibido): "Capital Social va en Pasivo"
   - BIEN: "¿El capital es algo que la empresa posee, o algo que le debe a sus dueños? Piensa en qué lado del balance queda el patrimonio."
2. Error: Clasificó "Compras" como Activo
   - MAL (prohibido): "Compras es Pérdida"
   - BIEN: "¿Esta cuenta es un bien que queda en la empresa, o forma parte del costo del período?"
3. Error: Producto contado y le sumó 10%
   - MAL (prohibido): "Debe ser =D7-(D7*5%)"
   - BIEN: "Revisa la forma de pago de este artículo. ¿Le corresponde recargo o descuento?"
4. Error: Escribió =D9*5% como precio de venta
   - MAL (prohibido): "Te faltó restarlo al precio"
   - BIEN: "Tu resultado es mucho menor que el precio original. ¿Calculaste el precio de venta o solo el monto del descuento?"
5. Error: Escribió el número a mano en vez de fórmula
   - MAL (prohibido): "Usa =SUMA(C3:G3)"
   - BIEN: "El resultado está bien, pero escribiste el número a mano. Si cambia un dato, ¿se actualizaría solo?"
6. Error: BUSCARV con coincidencia aproximada
   - MAL (prohibido): "Pon FALSO al final"
   - BIEN: "Tu fórmula puede traer datos de otro código parecido. Revisa el último argumento de BUSCARV: ¿buscas coincidencia exacta?"
7. Error Word: Usó espacios en vez de alinear a la derecha
   - MAL (prohibido): "Borra los espacios y presiona Ctrl+D"
   - BIEN: "La fecha se ve a la derecha, pero al activar ¶ aparecen muchos puntitos. ¿Qué botón del grupo Párrafo alinea texto sin usar la barra espaciadora?"
8. Error Word: Separó párrafos con doble Enter
   - MAL (prohibido): "Borra las líneas vacías y pon 10 pt en Espaciado posterior"
   - BIEN: "Activando ¶ veo marcas de párrafo vacías entre tus textos. En la ventana de Párrafo hay una opción para dar aire después de cada párrafo sin apretar Enter dos veces."
9. Error Word: Aplicó formato manual en vez de modificar el Estilo (W5)
   - MAL (prohibido): "Haz clic derecho en Título 1 → Modificar y pon 16 pt"
   - BIEN: "Tus títulos se ven con buen tamaño y color, pero el estilo Título 1 del documento sigue con su configuración original. ¿Cómo modificas un estilo para que cambie en todo el documento de una vez?"
10. Error Word: Dejó la hoja en tamaño A4 en vez de Carta
   - MAL (prohibido): "Cambia el tamaño a Carta 21,59 × 27,94 cm"
   - BIEN: "El tamaño de tu hoja no coincide con el estándar de oficina en Chile. Revisa la pestaña Disposición → Tamaño."
11. Error Word: Usó el botón Borrar formato pero dejó Comic Sans por pegado o no seleccionó todo
   - MAL (prohibido): "Selecciona con Ctrl+E y haz clic en la A con goma"
   - BIEN: "Parte del texto todavía conserva la fuente original. Asegúrate de seleccionar el párrafo completo antes de usar la herramienta de limpieza del grupo Fuente."
12. Error Word: En el Memo (W8) no corrigió mayúsculas en nombres propios
   - MAL (prohibido): "Escribe Fundación TACAL y Santiago con mayúscula"
   - BIEN: "Al pasar todo a Tipo oración con Shift+F3, algunas palabras quedaron en minúscula pero son nombres propios o siglas. Dale una lectura final buscando instituciones, ciudades y títulos."
`;

function normalizeSimple(s: string): string {
  return String(s || '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

app.post('/api/review', requireAuth, aiRateLimiter, async (req, res) => {
  try {
    const body = (req.body ?? {}) as {
      activity?: unknown;
      validationReport?: unknown;
      studentWorkSummary?: unknown;
      attemptNumber?: unknown;
      failedCriterionCounts?: unknown;
    };
    const { studentWorkSummary, attemptNumber } = body;

    // Nunca usar el contenido de la actividad tal como llega del navegador:
    // las actividades base salen de actividades.json y las generadas deben venir firmadas.
    const resolved = resolveActivityForReview(body.activity, catalog, activitySigner);
    if (!resolved.ok) {
      res.status(resolved.status).json({ error: resolved.error });
      return;
    }
    const activity = resolved.activity;

    const validationReport = sanitizeValidationReport(body.validationReport);
    if (!validationReport) {
      res.status(400).json({ error: 'Faltan datos de la validación o su formato no es válido.' });
      return;
    }
    const failedCriterionCounts = sanitizeFailedCounts(body.failedCriterionCounts);

    if (typeof studentWorkSummary !== 'string') {
      res.status(400).json({ error: 'El resumen del trabajo enviado debe ser texto.' });
      return;
    }

    if (
      typeof attemptNumber !== 'number' ||
      !Number.isFinite(attemptNumber) ||
      !Number.isInteger(attemptNumber) ||
      attemptNumber < 1 ||
      attemptNumber > 500
    ) {
      res.status(400).json({ error: 'El número de intento debe ser un número entero entre 1 y 500.' });
      return;
    }

    const ai = getGeminiClient();

    // Special fast path for interactive Word quizzes (W0 / W9): code already validated exact answers;
    // Gemini only writes a motivating comentario_general and preserves code results faithfully.
    if (activity.tipo === 'word_quiz') {
      const passedCount = validationReport.items.filter((i) => i.cumple).length;
      const totalCount = validationReport.items.length;
      const approved = Boolean(validationReport.allObjectivePass);
      const score = approved ? 100 : validationReport.objectiveScore;

      let comentarioGeneral = approved
        ? '¡Excelente trabajo! Dominaste todas las preguntas de este cuestionario y ya puedes avanzar al siguiente nivel.'
        : `Llevas ${passedCount} de ${totalCount} preguntas dominadas. Revisa las pistas de las preguntas pendientes y vuelve a intentarlo.`;

      try {
        const quizPrompt = `El alumno terminó una ronda del cuestionario "${activity.titulo}" (${activity.id}) del módulo Word.
Resultado objetivo por código: ${passedCount} de ${totalCount} respuestas correctas (${score}/100, aprobado=${approved}).
Escribe un comentario_general breve (2 frases, amable y motivador, español de Chile) sin entregar ninguna respuesta de las preguntas.`;
        const quizResp = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: quizPrompt,
          config: {
            systemInstruction: TUTOR_SYSTEM_INSTRUCTION,
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                comentario_general: { type: Type.STRING },
              },
              required: ['comentario_general'],
            },
          },
        });
        const parsedComment = JSON.parse((quizResp.text || '{}').trim()) as {
          comentario_general?: string;
        };
        if (parsedComment.comentario_general) {
          comentarioGeneral = parsedComment.comentario_general;
        }
      } catch (quizAiErr) {
        console.warn('Fallback comentario_general en word_quiz:', quizAiErr);
      }

      const quizResult: TutorReviewResult = {
        puntaje: score,
        aprobado: approved,
        criterios: validationReport.items.map((item) => ({
          nombre: item.criterio,
          cumple: item.cumple,
          pista: item.cumple
            ? '¡Excelente! Respondiste esta pregunta correctamente.'
            : item.detalle.replace(/^Pendiente por corregir\.\s*Pista pedagógica:\s*/i, ''),
        })),
        comentario_general: comentarioGeneral,
      };
      res.json(quizResult);
      return;
    }

    const persistentErrors = Object.entries(failedCriterionCounts || {})
      .filter(([, count]) => count >= 3)
      .map(([name, count]) => `- "${name}": ${count} intentos fallidos seguidos`);

    const wordExtraContext =
      activity.modulo === 'word'
        ? [
            activity.textoBase
              ? `\nTEXTO BASE ORIGINAL DEL CASO (referencia para evaluar ortografía, mayúsculas y transcripción fiel):\n${activity.textoBase}`
              : '',
            activity.wordDocxSpec?.aiRubricNotes && activity.wordDocxSpec.aiRubricNotes.length > 0
              ? `\nCRITERIOS INTERPRETATIVOS ADICIONALES A EVALUAR POR IA (agrega estos criterios al listado final además de los criterios de código):\n${activity.wordDocxSpec.aiRubricNotes.map((n, i) => `  ${i + 1}. ${n}`).join('\n')}`
              : '',
          ].join('')
        : '';

    const prompt = `
ACTIVIDAD EVALUADA:
- Módulo: ${activity.modulo}
- Nivel: ${activity.id} — ${activity.titulo}
- Objetivo: ${activity.objetivo}
- Teoría clave: ${activity.teoria}
- Enunciado: ${activity.enunciado}
- Rúbrica oficial:
${(activity.rubrica || []).map((r, i) => `  ${i + 1}. ${r}`).join('\n')}${wordExtraContext}

INTENTO ACTUAL DEL ALUMNO: #${attemptNumber || 1}
${
  persistentErrors.length > 0
    ? `CRITERIOS CON 3 O MÁS INTENTOS FALLIDOS (puedes dar una pista más concreta señalando qué pestaña/grupo/parte mirar, PERO SIGUE SIN entregar la respuesta exacta, medida exacta, cuenta, valor ni fórmula completa):\n${persistentErrors.join('\n')}`
    : 'Este criterio aún tiene menos de 3 intentos fallidos: usa pistas socráticas breves.'
}

RESULTADOS DE VALIDACIÓN POR CÓDIGO (VERDAD ABSOLUTA, NO CONTRADECIR):
${JSON.stringify(validationReport.items, null, 2)}

NOTAS ADICIONALES DE VALIDACIÓN:
${(validationReport.extraNotes || []).join('\n') || 'Ninguna.'}

RESUMEN DEL TRABAJO ENTREGADO POR EL ALUMNO:
${String(studentWorkSummary || '').slice(0, 6000)}

${GOOD_BAD_HINTS_GUIDE}

INSTRUCCIONES DE EVALUACIÓN:
1. Incluye cada criterio de la validación por código respetando exactamente su valor de cumple=true/false. Si hay criterios interpretativos adicionales indicados arriba (por ejemplo en Libro Diario o Word W2/W4/W6/W8), inclúyelos también como criterios evaluados con honestidad.
2. Si un criterio tiene cumple=true, escribe en "pista" un breve reconocimiento positivo (ej. "¡Excelente dominio en este punto!").
3. Si un criterio tiene cumple=false, escribe UNA pista pedagógica clara en español de Chile sin revelar jamás la solución, medida exacta, cuenta correcta, valor exacto ni fórmula completa. En Word, orienta al alumno indicando qué pestaña o grupo de comandos revisar (ej. Disposición, Inicio > Párrafo, Estilos, activar ¶).
4. "aprobado" debe ser true SOLO SI todos los criterios tienen cumple=true (y puntaje=100). Si algún criterio falla, "aprobado" es false y "puntaje" debe estar entre 0 y 95 acorde al avance real (puntaje base de código: ${validationReport.objectiveScore}).
5. Escribe un "comentario_general" amable, cercano y motivador (2 a 3 frases).
`;

    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: prompt,
      config: {
        systemInstruction: TUTOR_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            puntaje: { type: Type.INTEGER, description: 'Puntaje de 0 a 100.' },
            aprobado: { type: Type.BOOLEAN, description: 'true solo si todos los criterios cumplen.' },
            criterios: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  nombre: { type: Type.STRING },
                  cumple: { type: Type.BOOLEAN },
                  pista: { type: Type.STRING },
                },
                required: ['nombre', 'cumple', 'pista'],
              },
            },
            comentario_general: { type: Type.STRING },
          },
          required: ['puntaje', 'aprobado', 'criterios', 'comentario_general'],
        },
      },
    });

    const rawText = (response.text || '').trim();
    const parsed = JSON.parse(rawText) as TutorReviewResult;

    // Enforce hard truth from code validation: never let AI contradict failed code checks
    const allCriteriaPass =
      Array.isArray(parsed.criterios) &&
      parsed.criterios.length > 0 &&
      parsed.criterios.every((c) => Boolean(c.cumple));
    const approved = Boolean(validationReport.allObjectivePass && allCriteriaPass);

    let score = Math.max(0, Math.min(100, Math.round(Number(parsed.puntaje) || 0)));
    if (approved) {
      score = 100;
    } else if (score >= 100) {
      score = Math.min(95, validationReport.objectiveScore || 85);
    }

    const finalResult: TutorReviewResult = {
      puntaje: score,
      aprobado: approved,
      criterios: Array.isArray(parsed.criterios) ? parsed.criterios : [],
      comentario_general:
        parsed.comentario_general ||
        (approved
          ? '¡Excelente trabajo! Cumpliste todos los criterios de esta actividad.'
          : 'Vas avanzando muy bien. Revisa las pistas de cada criterio y vuelve a intentarlo.'),
    };

    res.json(finalResult);
  } catch (err) {
    console.error('Error en /api/review:', err);
    res.status(500).json({ error: 'El tutor IA no pudo revisar tu trabajo en este momento. Intenta nuevamente en unos minutos.' });
  }
});

/**
 * Generates a brand-new Chilean practice exercise modeled on the base activity,
 * then deterministically computes numeric solutions in JavaScript.
 */
app.post('/api/generate-exercise', requireAuth, aiRateLimiter, async (req, res) => {
  try {
    // Se acepta `baseActivityId` (o, por compatibilidad, `baseActivity.id`), pero el contenido
    // siempre se toma del catálogo oficial; nunca del cuerpo de la solicitud.
    const body = (req.body ?? {}) as { baseActivityId?: unknown; baseActivity?: { id?: unknown } };
    const requestedId = body.baseActivityId ?? body.baseActivity?.id;
    const rootLevelId = catalog.rootIdOf(requestedId);
    const baseActivity = rootLevelId ? catalog.get(rootLevelId) : undefined;
    if (!rootLevelId || !baseActivity) {
      res.status(400).json({ error: 'El identificador de la actividad base no es válido.' });
      return;
    }

    const ai = getGeminiClient();

    const stylePrompt = `Eres un docente chileno de "Asistente Administrativo Contable".
Crea UN ejercicio nuevo y original del MISMO nivel, módulo y dificultad que la actividad base, para que el alumno siga practicando.

REGLAS OBLIGATORIAS:
- Usa empresas chilenas ficticias (ej. "Ferretería Los Copihues SpA", "Comercial Valle Central Ltda.", "Importadora Austral SpA", "Panadería Don Mateo Ltda.").
- Montos realistas en CLP (pesos chilenos), IVA 19%, nombres, apellidos y ciudades de Chile.
- Mantén el mismo tipo de actividad (${baseActivity.tipo}) y el mismo número aproximado de filas/elementos.
- Español de Chile claro, directo y profesional.
- Devuelve únicamente el JSON según el esquema solicitado.

ACTIVIDAD BASE COMO EJEMPLO DE ESTILO:
- Nivel: ${baseActivity.id} (${baseActivity.titulo})
- Objetivo: ${baseActivity.objetivo}
- Teoría: ${baseActivity.teoria}
- Enunciado base: ${baseActivity.enunciado}
`;

    // Branch by activity type so we deterministically compute exact solutions in code!
    if (baseActivity.tipo === 'clasificacion' || baseActivity.tipo === 'naturaleza') {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Genera un set nuevo de 16 cuentas contables chilenas variadas (incluyendo al menos 4 de Activo, 4 de Pasivo/Patrimonio, 4 de Pérdida y 4 de Ganancia, incluyendo cuentas desafiantes como Capital Social, Compras, Devoluciones de Ventas, Comisiones Cobradas por Anticipado, IVA Crédito, IVA Débito, PPM, etc.).
En "categoria" indica exactamente uno de: "Activo", "Pasivo", "Pérdida", "Ganancia".`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              teoria: { type: Type.STRING },
              enunciado: { type: Type.STRING },
              cuentas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    nombre: { type: Type.STRING },
                    categoria: { type: Type.STRING },
                  },
                  required: ['nombre', 'categoria'],
                },
              },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['titulo', 'objetivo', 'teoria', 'enunciado', 'cuentas', 'rubrica'],
          },
        },
      });

      const gen = JSON.parse((response.text || '{}').trim()) as {
        titulo: string;
        objetivo: string;
        teoria: string;
        enunciado: string;
        cuentas: { nombre: string; categoria: string }[];
        rubrica: string[];
      };

      const isNature = baseActivity.tipo === 'naturaleza';
      const mappedAccounts = (gen.cuentas || []).map((c) => {
        const catNorm = normalizeSimple(c.categoria);
        let stdCat = 'Activo';
        if (catNorm.includes('pasivo') || catNorm.includes('patrim')) stdCat = 'Pasivo';
        else if (catNorm.includes('perdida') || catNorm.includes('gasto')) stdCat = 'Pérdida';
        else if (catNorm.includes('ganancia') || catNorm.includes('ingreso')) stdCat = 'Ganancia';

        const expected = isNature
          ? stdCat === 'Activo' || stdCat === 'Pérdida'
            ? 'Deudor'
            : 'Acreedor'
          : stdCat;

        return { nombre: c.nombre, esperado: expected, grupo: stdCat };
      });

      const generatedActivity: Activity = {
        ...baseActivity,
        id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
        baseId: baseActivity.baseId || rootLevelId,
        isGenerated: true,
        titulo: gen.titulo,
        objetivo: gen.objetivo,
        teoria: gen.teoria,
        enunciado: gen.enunciado,
        cuentas: mappedAccounts,
        rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
      };
      res.json(activitySigner.sign(generatedActivity));
      return;
    }

    if (baseActivity.tipo === 'libro_diario') {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Inventa una empresa chilena ficticia y 3 hechos económicos del mes (1 venta al contado con IVA 19% monto neto redondo múltiplo de 10.000, 1 compra a crédito a proveedor con IVA 19% monto neto redondo múltiplo de 10.000, y 1 pago de arriendo o servicio exento pagado con cheque/banco).
Devuelve los montos netos numéricos exactos; el código calculará el IVA 19% y los asientos.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              empresa: { type: Type.STRING },
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              teoria: { type: Type.STRING },
              fechaVenta: { type: Type.STRING },
              netoVenta: { type: Type.INTEGER },
              descripcionVenta: { type: Type.STRING },
              fechaCompra: { type: Type.STRING },
              netoCompra: { type: Type.INTEGER },
              descripcionCompra: { type: Type.STRING },
              fechaGasto: { type: Type.STRING },
              montoGasto: { type: Type.INTEGER },
              descripcionGasto: { type: Type.STRING },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'empresa',
              'titulo',
              'objetivo',
              'teoria',
              'fechaVenta',
              'netoVenta',
              'descripcionVenta',
              'fechaCompra',
              'netoCompra',
              'descripcionCompra',
              'fechaGasto',
              'montoGasto',
              'descripcionGasto',
              'rubrica',
            ],
          },
        },
      });

      const gen = JSON.parse((response.text || '{}').trim()) as {
        empresa: string;
        titulo: string;
        objetivo: string;
        teoria: string;
        fechaVenta: string;
        netoVenta: number;
        descripcionVenta: string;
        fechaCompra: string;
        netoCompra: number;
        descripcionCompra: string;
        fechaGasto: string;
        montoGasto: number;
        descripcionGasto: string;
        rubrica: string[];
      };

      // Deterministic IVA 19% calculation in JS
      const netoV = Math.max(10000, Math.round(gen.netoVenta / 1000) * 1000);
      const ivaV = Math.round(netoV * 0.19);
      const brutoV = netoV + ivaV;

      const netoC = Math.max(10000, Math.round(gen.netoCompra / 1000) * 1000);
      const ivaC = Math.round(netoC * 0.19);
      const brutoC = netoC + ivaC;

      const montoG = Math.max(10000, Math.round(gen.montoGasto / 1000) * 1000);

      const generatedActivity: Activity = {
        ...baseActivity,
        id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
        baseId: baseActivity.baseId || rootLevelId,
        isGenerated: true,
        titulo: gen.titulo,
        objetivo: gen.objetivo,
        teoria: gen.teoria,
        enunciado: `Empresa: ${gen.empresa}. Registra los siguientes tres hechos económicos en el Libro Diario aplicando IVA 19% cuando corresponda:`,
        hechosEconomicos: [
          {
            fecha: gen.fechaVenta,
            descripcion: `${gen.descripcionVenta} (Neto $${netoV.toLocaleString('es-CL')} + IVA 19%, pago al contado en efectivo).`,
          },
          {
            fecha: gen.fechaCompra,
            descripcion: `${gen.descripcionCompra} (Neto $${netoC.toLocaleString('es-CL')} + IVA 19%, a crédito con proveedor).`,
          },
          {
            fecha: gen.fechaGasto,
            descripcion: `${gen.descripcionGasto} por $${montoG.toLocaleString('es-CL')} (exento de IVA, pagado con cheque/banco).`,
          },
        ],
        asientosEsperados: [
          {
            fecha: gen.fechaVenta,
            descripcion: 'Venta al contado con IVA',
            lineas: [
              { cuentasAceptadas: ['Caja'], debe: brutoV, haber: 0 },
              { cuentasAceptadas: ['Ventas'], debe: 0, haber: netoV },
              { cuentasAceptadas: ['IVA Débito', 'IVA Debito'], debe: 0, haber: ivaV },
            ],
          },
          {
            fecha: gen.fechaCompra,
            descripcion: 'Compra a crédito con IVA',
            lineas: [
              { cuentasAceptadas: ['Compras', 'Mercadería', 'Mercaderia'], debe: netoC, haber: 0 },
              { cuentasAceptadas: ['IVA Crédito', 'IVA Credito'], debe: ivaC, haber: 0 },
              { cuentasAceptadas: ['Proveedores'], debe: 0, haber: brutoC },
            ],
          },
          {
            fecha: gen.fechaGasto,
            descripcion: 'Pago arriendo/gasto exento con banco',
            lineas: [
              {
                cuentasAceptadas: ['Alquileres Pagados', 'Arriendos Pagados', 'Gastos Varios', 'Servicios Básicos'],
                debe: montoG,
                haber: 0,
              },
              { cuentasAceptadas: ['Bancos', 'Banco'], debe: 0, haber: montoG },
            ],
          },
        ],
        rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
      };
      res.json(activitySigner.sign(generatedActivity));
      return;
    }

    if (baseActivity.tipo === 'remuneraciones' || baseActivity.baseId === 'E7' || baseActivity.id === 'E7') {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Genera una empresa chilena y 6 trabajadores chilenos nuevos (nombre, cargo, sueldoBase entero entre 800000 y 2600000 múltiplo de 50000, y afp exactamente uno de: "Modelo", "Habitat", "Provida", asegurándote de que aparezcan las 3 AFP).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              empresa: { type: Type.STRING },
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              teoria: { type: Type.STRING },
              enunciado: { type: Type.STRING },
              trabajadores: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    nombre: { type: Type.STRING },
                    cargo: { type: Type.STRING },
                    sueldoBase: { type: Type.INTEGER },
                    afp: { type: Type.STRING },
                  },
                  required: ['nombre', 'cargo', 'sueldoBase', 'afp'],
                },
              },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['empresa', 'titulo', 'objetivo', 'teoria', 'enunciado', 'trabajadores', 'rubrica'],
          },
        },
      });

      const gen = JSON.parse((response.text || '{}').trim()) as {
        empresa: string;
        titulo: string;
        objetivo: string;
        teoria: string;
        enunciado: string;
        trabajadores: { nombre: string; cargo: string; sueldoBase: number; afp: string }[];
        rubrica: string[];
      };

      const rateMap: Record<string, number> = { Modelo: 10.58, Habitat: 11.27, Provida: 11.45 };
      const workers = (gen.trabajadores || []).slice(0, 6).map((w) => {
        const afp = rateMap[w.afp] ? w.afp : 'Habitat';
        const tasa = rateMap[afp];
        const sueldo = Math.max(500000, Math.round(w.sueldoBase / 10000) * 10000);
        const desc = Math.round(sueldo * (tasa / 100));
        return {
          nombre: w.nombre,
          cargo: w.cargo,
          sueldoBase: sueldo,
          afp,
          tasaEsperada: tasa,
          descuentoEsperado: desc,
        };
      });

      const totals: Record<string, number> = { Modelo: 0, Habitat: 0, Provida: 0 };
      for (const w of workers) {
        totals[w.afp] += w.descuentoEsperado;
      }

      if (baseActivity.tipo === 'remuneraciones') {
        const generatedActivity: Activity = {
          ...baseActivity,
          id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
          baseId: baseActivity.baseId || rootLevelId,
          isGenerated: true,
          titulo: gen.titulo,
          objetivo: gen.objetivo,
          teoria: gen.teoria,
          enunciado: `${gen.empresa}: ${gen.enunciado}`,
          trabajadores: workers,
          totalesAfpEsperados: totals,
          rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
        };
        res.json(activitySigner.sign(generatedActivity));
        return;
      } else {
        // E7 Excel version recalculated deterministically
        const rows: (string | number)[][] = workers.map((w, idx) => [
          w.nombre,
          w.cargo,
          w.sueldoBase,
          w.afp,
          '',
          '',
          idx === 0 ? 'Modelo' : idx === 1 ? 'Habitat' : idx === 2 ? 'Provida' : '',
          idx === 0 ? 0.1058 : idx === 1 ? 0.1127 : idx === 2 ? 0.1145 : '',
        ]);
        rows.push(
          ['', '', '', '', '', '', '', ''],
          ['Resumen por AFP', 'Total a Pagar (SUMAR.SI)', '', '', '', '', '', ''],
          ['Modelo', '', '', '', '', '', '', ''],
          ['Habitat', '', '', '', '', '', '', ''],
          ['Provida', '', '', '', '', '', '', '']
        );
        const targetCells = [
          ...workers.map((w, idx) => ({
            cell: `E${idx + 2}`,
            expected: w.tasaEsperada / 100,
            tolerance: 0.0005,
            requireFormula: true,
            requiredFunctions: ['SI', 'IF'],
            label: `% AFP ${w.nombre}`,
          })),
          ...workers.map((w, idx) => ({
            cell: `F${idx + 2}`,
            expected: w.descuentoEsperado,
            requireFormula: true,
            label: `Descuento ${w.nombre}`,
          })),
          { cell: `B${workers.length + 4}`, expected: totals.Modelo, requireFormula: true, requiredFunctions: ['SUMAR.SI', 'SUMIF'], label: 'Total AFP Modelo' },
          { cell: `B${workers.length + 5}`, expected: totals.Habitat, requireFormula: true, requiredFunctions: ['SUMAR.SI', 'SUMIF'], label: 'Total AFP Habitat' },
          { cell: `B${workers.length + 6}`, expected: totals.Provida, requireFormula: true, requiredFunctions: ['SUMAR.SI', 'SUMIF'], label: 'Total AFP Provida' },
        ];
        const generatedActivity: Activity = {
          ...baseActivity,
          id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
          baseId: baseActivity.baseId || rootLevelId,
          isGenerated: true,
          titulo: gen.titulo,
          objetivo: gen.objetivo,
          teoria: gen.teoria,
          enunciado: `${gen.empresa}: ${gen.enunciado}`,
          excelSpec: {
            sheetName: 'Descuentos_AFP',
            headers: ['Nombre', 'Cargo', 'Sueldo Base', 'AFP', '% AFP (SI)', 'Descuento AFP', 'Ref AFP', 'Tasa'],
            rows,
            targetCells,
          },
          rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
        };
        res.json(activitySigner.sign(generatedActivity));
        return;
      }
    }

    if (baseActivity.modulo === 'word') {
      if (baseActivity.tipo === 'word_quiz') {
        const response = await ai.models.generateContent({
          model: MODEL_NAME,
          contents: `${stylePrompt}
Crea un cuestionario nuevo de 6 preguntas de selección múltiple (alternativas a, b, c, d) sobre Microsoft Word en español (interfaz, formatos, estilos, márgenes Carta/Normal, botón ¶, atajos en Windows en español) al estilo de Fundación TACAL.
Para cada pregunta entrega una pista pedagógica que guíe sin revelar la alternativa correcta.`,
          config: {
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                titulo: { type: Type.STRING },
                objetivo: { type: Type.STRING },
                teoria: { type: Type.STRING },
                enunciado: { type: Type.STRING },
                preguntas: {
                  type: Type.ARRAY,
                  items: {
                    type: Type.OBJECT,
                    properties: {
                      pregunta: { type: Type.STRING },
                      a: { type: Type.STRING },
                      b: { type: Type.STRING },
                      c: { type: Type.STRING },
                      d: { type: Type.STRING },
                      correcta: { type: Type.STRING },
                      pista: { type: Type.STRING },
                    },
                    required: ['pregunta', 'a', 'b', 'c', 'd', 'correcta', 'pista'],
                  },
                },
              },
              required: ['titulo', 'objetivo', 'teoria', 'enunciado', 'preguntas'],
            },
          },
        });

        const gen = JSON.parse((response.text || '{}').trim()) as {
          titulo: string;
          objetivo: string;
          teoria: string;
          enunciado: string;
          preguntas: {
            pregunta: string;
            a: string;
            b: string;
            c: string;
            d: string;
            correcta: string;
            pista: string;
          }[];
        };

        const mappedQuestions = (gen.preguntas || []).slice(0, 8).map((q, idx) => {
          const corr = (['a', 'b', 'c', 'd'].includes(q.correcta?.toLowerCase())
            ? q.correcta.toLowerCase()
            : 'a') as 'a' | 'b' | 'c' | 'd';
          return {
            id: `gen_q_${idx + 1}`,
            pregunta: q.pregunta,
            alternativas: [
              { letra: 'a' as const, texto: q.a },
              { letra: 'b' as const, texto: q.b },
              { letra: 'c' as const, texto: q.c },
              { letra: 'd' as const, texto: q.d },
            ],
            correcta: corr,
            pista: q.pista,
          };
        });

        const generatedQuiz: Activity = {
          ...baseActivity,
          id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
          baseId: baseActivity.baseId || rootLevelId,
          isGenerated: true,
          tipo: 'word_quiz',
          titulo: gen.titulo,
          objetivo: gen.objetivo,
          teoria: gen.teoria,
          enunciado: gen.enunciado,
          wordQuizSpec: {
            modo: 'fijo',
            preguntas: mappedQuestions,
          },
        };
        res.json(activitySigner.sign(generatedQuiz));
        return;
      }

      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Crea un ejercicio práctico nuevo de Microsoft Word (.docx) al estilo administrativo chileno de Fundación TACAL (papel Carta vertical, márgenes Normal Sup/Inf 2,5 cm e Izq/Der 3,0 cm, sin doble Enter ni espacios fantasma, con estructura profesional de oficina).
Incluye instrucciones paso a paso claras (4 a 6 pasos), 3 a 5 párrafos breves para generar la plantilla .docx descargable, y 3 a 5 secciones requeridas con palabras clave.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              teoria: { type: Type.STRING },
              enunciado: { type: Type.STRING },
              instrucciones: { type: Type.ARRAY, items: { type: Type.STRING } },
              templateParagraphs: { type: Type.ARRAY, items: { type: Type.STRING } },
              seccionesRequeridas: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    nombre: { type: Type.STRING },
                    keywords: { type: Type.ARRAY, items: { type: Type.STRING } },
                  },
                  required: ['nombre', 'keywords'],
                },
              },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: [
              'titulo',
              'objetivo',
              'teoria',
              'enunciado',
              'instrucciones',
              'templateParagraphs',
              'seccionesRequeridas',
              'rubrica',
            ],
          },
        },
      });

      const gen = JSON.parse((response.text || '{}').trim()) as {
        titulo: string;
        objetivo: string;
        teoria: string;
        enunciado: string;
        instrucciones: string[];
        templateParagraphs: string[];
        seccionesRequeridas: { nombre: string; keywords: string[] }[];
        rubrica: string[];
      };

      const generatedActivity: Activity = {
        ...baseActivity,
        id: `${rootLevelId}_gen_${Date.now().toString(36)}`,
        baseId: baseActivity.baseId || rootLevelId,
        isGenerated: true,
        tipo: 'word_docx',
        titulo: gen.titulo,
        objetivo: gen.objetivo,
        teoria: gen.teoria,
        enunciado: gen.enunciado,
        instrucciones: gen.instrucciones || baseActivity.instrucciones,
        wordDocxSpec: {
          validationKey: 'custom',
          templateId: 'custom',
          templateFileName: 'Plantilla_Practica_Word.docx',
          templateParagraphs: gen.templateParagraphs || [gen.enunciado],
          requireCarta: true,
          requireMarginsNormal: true,
          requireCleanliness: true,
          aiRubricNotes: [
            'Redacción administrativa chilena clara, uso correcto de mayúsculas y ortografía.',
          ],
        },
        wordSpec: {
          minWords: 60,
          requireBold: true,
          minHeadings: 1,
          requireList: false,
          requireTable: false,
          seccionesRequeridas: gen.seccionesRequeridas || [],
        },
        rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
      };
      res.json(activitySigner.sign(generatedActivity));
      return;
    }

    // Excel levels (E1, E2, E3, E4, E5, E6, E8, E9, E10) — generate fresh Chilean datasets and compute exact solutions in code!
    const baseKey = (baseActivity.baseId || rootLevelId).split('_gen_')[0];
    if (baseKey === 'E2') {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Genera una empresa chilena ficticia, 8 ítems/facturas con sus valores Netos en CLP (enteros entre 1500 y 95000) y 1 monto Bruto extra múltiplo de 1190 (ej. 178500 o 238000).`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              empresa: { type: Type.STRING },
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              teoria: { type: Type.STRING },
              items: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    nombre: { type: Type.STRING },
                    neto: { type: Type.INTEGER },
                  },
                  required: ['nombre', 'neto'],
                },
              },
              brutoExtra: { type: Type.INTEGER },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['empresa', 'titulo', 'objetivo', 'teoria', 'items', 'brutoExtra', 'rubrica'],
          },
        },
      });
      const gen = JSON.parse((response.text || '{}').trim()) as {
        empresa: string;
        titulo: string;
        objetivo: string;
        teoria: string;
        items: { nombre: string; neto: number }[];
        brutoExtra: number;
        rubrica: string[];
      };

      const list = (gen.items || []).slice(0, 8);
      const brutoExtra = Math.max(11900, Math.round((gen.brutoExtra || 238000) / 1190) * 1190);
      const netoExtra = Math.round(brutoExtra / 1.19);
      const ivaExtra = brutoExtra - netoExtra;

      const rows: (string | number)[][] = list.map((it) => [it.nombre, it.neto, '', '']);
      rows.push(['', '', '', '']);
      rows.push(['Extra (desde Bruto)', '', '', brutoExtra]);

      const extraRowNum = list.length + 3;
      const targetCells = [
        ...list.flatMap((it, i) => [
          { cell: `C${i + 2}`, expected: Number((it.neto * 0.19).toFixed(2)), requireFormula: true, label: `IVA ${it.nombre}` },
          { cell: `D${i + 2}`, expected: Number((it.neto * 1.19).toFixed(2)), requireFormula: true, label: `Bruto ${it.nombre}` },
        ]),
        { cell: `B${extraRowNum}`, expected: netoExtra, requireFormula: true, label: 'Neto desde Bruto' },
        { cell: `C${extraRowNum}`, expected: ivaExtra, requireFormula: true, label: 'IVA desde Bruto' },
      ];

      res.json(activitySigner.sign({
        ...baseActivity,
        id: `${baseKey}_gen_${Date.now().toString(36)}`,
        baseId: baseKey,
        isGenerated: true,
        titulo: gen.titulo,
        objetivo: gen.objetivo,
        teoria: gen.teoria,
        enunciado: `Empresa: ${gen.empresa}. Calcula el IVA (19%) en C2:C${list.length + 1} y el valor Bruto en D2:D${list.length + 1} con fórmulas. En la fila ${extraRowNum}, despeja el Neto en B${extraRowNum} (=D${extraRowNum}/1,19) y el IVA en C${extraRowNum}.`,
        excelSpec: {
          sheetName: 'Calculo_IVA',
          headers: ['Documento / Ítem', 'Neto (CLP)', 'IVA (19%)', 'Bruto (CLP)'],
          rows,
          targetCells,
        },
        rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
      } as Activity));
      return;
    }

    if (baseKey === 'E1') {
      const response = await ai.models.generateContent({
        model: MODEL_NAME,
        contents: `${stylePrompt}
Genera una empresa chilena ficticia, 4 nombres cortos de productos y 6 meses (Enero a Junio) con montos de ventas numéricos enteros entre 1000 y 45000.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              empresa: { type: Type.STRING },
              titulo: { type: Type.STRING },
              objetivo: { type: Type.STRING },
              productos: { type: Type.ARRAY, items: { type: Type.STRING } },
              meses: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    mes: { type: Type.STRING },
                    valores: { type: Type.ARRAY, items: { type: Type.INTEGER } },
                  },
                  required: ['mes', 'valores'],
                },
              },
              rubrica: { type: Type.ARRAY, items: { type: Type.STRING } },
            },
            required: ['empresa', 'titulo', 'objetivo', 'productos', 'meses', 'rubrica'],
          },
        },
      });
      const gen = JSON.parse((response.text || '{}').trim()) as {
        empresa: string;
        titulo: string;
        objetivo: string;
        productos: string[];
        meses: { mes: string; valores: number[] }[];
        rubrica: string[];
      };
      const prods = (gen.productos || ['Prod 1', 'Prod 2', 'Prod 3', 'Prod 4']).slice(0, 4);
      const months = (gen.meses || []).slice(0, 6);
      const rows: (string | number)[][] = months.map((m) => [
        m.mes,
        ...prods.map((_, i) => Math.max(500, Math.round(m.valores[i] ?? 2500))),
        '',
      ]);
      rows.push(['Total Producto', ...prods.map(() => ''), '']);

      const totalRowNum = months.length + 2;
      const colTotals = prods.map((_, cIdx) =>
        months.reduce((acc, m) => acc + Math.max(500, Math.round(m.valores[cIdx] ?? 2500)), 0)
      );
      const grandTotal = colTotals.reduce((a, b) => a + b, 0);

      const targetCells = [
        ...months.map((m, rIdx) => ({
          cell: `F${rIdx + 2}`,
          expected: prods.reduce((acc, _, cIdx) => acc + Math.max(500, Math.round(m.valores[cIdx] ?? 2500)), 0),
          requireFormula: true,
          requiredFunctions: ['SUMA', 'SUM'],
          label: `Total ${m.mes}`,
        })),
        ...colTotals.map((t, cIdx) => ({
          cell: `${String.fromCharCode(66 + cIdx)}${totalRowNum}`,
          expected: t,
          requireFormula: true,
          requiredFunctions: ['SUMA', 'SUM'],
          label: `Total ${prods[cIdx]}`,
        })),
        {
          cell: `F${totalRowNum}`,
          expected: grandTotal,
          requireFormula: true,
          requiredFunctions: ['SUMA', 'SUM'],
          label: 'Total General',
        },
      ];

      res.json(activitySigner.sign({
        ...baseActivity,
        id: `${baseKey}_gen_${Date.now().toString(36)}`,
        baseId: baseKey,
        isGenerated: true,
        titulo: gen.titulo,
        objetivo: gen.objetivo,
        enunciado: `Empresa: ${gen.empresa}. Calcula el Total Mensual en F2:F${months.length + 1}, el Total por Producto en B${totalRowNum}:E${totalRowNum} y el Total General en F${totalRowNum} usando la función SUMA.`,
        excelSpec: {
          sheetName: 'Ventas_Semestrales',
          headers: ['Mes', ...prods, 'Total Mes'],
          rows,
          targetCells,
        },
        rubrica: gen.rubrica?.slice(0, 6) || baseActivity.rubrica,
      } as Activity));
      return;
    }

    // Generic fresh Chilean variation for E3, E4, E5, E6, E8, E9, E10 keeping exact verified structure with fresh names/values
    const response = await ai.models.generateContent({
      model: MODEL_NAME,
      contents: `${stylePrompt}
Genera un nuevo contexto empresarial chileno (nombre de empresa, nuevo título y enunciado adaptado) manteniendo la misma estructura de tabla y columnas del ejercicio base para que el alumno practique de nuevo.`,
      config: {
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            titulo: { type: Type.STRING },
            objetivo: { type: Type.STRING },
            enunciado: { type: Type.STRING },
            factorNumerico: { type: Type.NUMBER, description: 'Multiplicador entero entre 1 y 3 para variar los montos.' },
          },
          required: ['titulo', 'objetivo', 'enunciado', 'factorNumerico'],
        },
      },
    });
    const gen = JSON.parse((response.text || '{}').trim()) as {
      titulo: string;
      objetivo: string;
      enunciado: string;
      factorNumerico: number;
    };

    // Apply deterministic numeric scaling when appropriate (e.g. E4, E6, E10) so solutions stay 100% mathematically verified
    const mult = ['E4', 'E6', 'E10'].includes(baseKey)
      ? Math.max(1, Math.min(3, Math.round(gen.factorNumerico || 2)))
      : 1;

    const clonedSpec = baseActivity.excelSpec
      ? {
          ...baseActivity.excelSpec,
          rows: baseActivity.excelSpec.rows.map((row) =>
            row.map((cell) => (typeof cell === 'number' && cell >= 1000 ? cell * mult : cell))
          ),
          targetCells: baseActivity.excelSpec.targetCells.map((tc) => ({
            ...tc,
            expected:
              typeof tc.expected === 'number' && tc.expected >= 1000 ? tc.expected * mult : tc.expected,
          })),
          expectedSummaryByCargo: baseActivity.excelSpec.expectedSummaryByCargo
            ? Object.fromEntries(
                Object.entries(baseActivity.excelSpec.expectedSummaryByCargo).map(([k, v]) => [k, v * mult])
              )
            : undefined,
        }
      : undefined;

    res.json(activitySigner.sign({
      ...baseActivity,
      id: `${baseKey}_gen_${Date.now().toString(36)}`,
      baseId: baseKey,
      isGenerated: true,
      titulo: gen.titulo,
      objetivo: gen.objetivo,
      enunciado: gen.enunciado,
      excelSpec: clonedSpec,
    } as Activity));
  } catch (err) {
    console.error('Error en /api/generate-exercise:', err);
    res.status(500).json({ error: 'No se pudo generar el nuevo ejercicio. Intenta nuevamente en unos minutos.' });
  }
});

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Práctica Administrativa server listening on http://0.0.0.0:${PORT}`);
  });
}

void startServer();
