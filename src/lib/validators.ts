import type {
  Activity,
  CodeValidationItem,
  CodeValidationReport,
  JournalRowInput,
  ParsedExcelWorkbook,
  ParsedWordDocument,
  RemuneracionesInput,
} from '../types';
import { normalizeText, parseChileanNumber } from './excelEngine';
import { validateWordDocxOoxml } from './wordDocxEngine';

export function validateClassification(
  activity: Activity,
  answers: Record<string, string>
): CodeValidationReport {
  const cuentas = activity.cuentas ?? [];
  const items: CodeValidationItem[] = [];
  const extraNotes: string[] = [];

  const unanswered = cuentas.filter((c) => !answers[c.nombre]);
  items.push({
    criterio:
      activity.tipo === 'naturaleza'
        ? 'Identificación completa sin cuentas sin responder'
        : 'Clasificación completa de todas las cuentas sin dejar filas vacías',
    cumple: unanswered.length === 0,
    detalle:
      unanswered.length === 0
        ? `Respondiste las ${cuentas.length} cuentas.`
        : `Faltan ${unanswered.length} cuentas por seleccionar (ej: ${unanswered.slice(0, 3).map((u) => u.nombre).join(', ')}).`,
  });

  const categories = activity.opcionesClasificacion ?? ['Activo', 'Pasivo', 'Pérdida', 'Ganancia'];
  let totalCorrect = 0;

  for (const cat of categories) {
    const expectedInCat = cuentas.filter((c) => c.esperado === cat);
    if (expectedInCat.length === 0) continue;

    const wrongInCat = expectedInCat.filter((c) => answers[c.nombre] !== c.esperado);
    const correctInCat = expectedInCat.length - wrongInCat.length;
    totalCorrect += correctInCat;

    const labelMap: Record<string, string> = {
      Activo: 'Clasificación de cuentas de Activo',
      Pasivo: 'Clasificación de cuentas de Pasivo y Patrimonio',
      Pérdida: 'Clasificación de cuentas de Pérdida (costos y gastos)',
      Ganancia: 'Clasificación de cuentas de Ganancia (ingresos)',
      Deudor: 'Naturaleza de cuentas con saldo Deudor (Activo y Pérdida)',
      Acreedor: 'Naturaleza de cuentas con saldo Acreedor (Pasivo y Ganancia)',
    };

    const errorSummary = wrongInCat
      .slice(0, 5)
      .map((w) => `"${w.nombre}" (el alumno marcó ${answers[w.nombre] || 'vacío'})`)
      .join('; ');

    items.push({
      criterio: labelMap[cat] ?? `Cuentas de ${cat}`,
      cumple: wrongInCat.length === 0,
      detalle:
        wrongInCat.length === 0
          ? `Todas correctas (${correctInCat}/${expectedInCat.length}).`
          : `${correctInCat}/${expectedInCat.length} correctas. Errores detectados en: ${errorSummary}${wrongInCat.length > 5 ? ` y ${wrongInCat.length - 5} más` : ''}.`,
    });
  }

  const ratio = cuentas.length > 0 ? totalCorrect / cuentas.length : 0;
  const allObjectivePass = unanswered.length === 0 && totalCorrect === cuentas.length;
  const objectiveScore = allObjectivePass ? 100 : Math.min(95, Math.round(ratio * 100));

  return { items, objectiveScore, allObjectivePass, extraNotes };
}

export function validateJournal(
  activity: Activity,
  rows: JournalRowInput[]
): CodeValidationReport {
  const items: CodeValidationItem[] = [];
  const extraNotes: string[] = [];

  const nonEmptyRows = rows.filter(
    (r) =>
      r.fecha.trim() ||
      r.cuenta.trim() ||
      r.glosa.trim() ||
      r.debe.trim() ||
      r.haber.trim()
  );

  const hasEmptyInterior = nonEmptyRows.some((r) => {
    const d = parseChileanNumber(r.debe) ?? 0;
    const h = parseChileanNumber(r.haber) ?? 0;
    return !r.cuenta.trim() || (d === 0 && h === 0) || (d > 0 && h > 0);
  });

  let totalDebe = 0;
  let totalHaber = 0;
  for (const r of nonEmptyRows) {
    totalDebe += parseChileanNumber(r.debe) ?? 0;
    totalHaber += parseChileanNumber(r.haber) ?? 0;
  }

  const cuadra = nonEmptyRows.length >= 2 && Math.abs(totalDebe - totalHaber) <= 1 && !hasEmptyInterior;
  items.push({
    criterio: 'Cuadratura contable (Total Debe = Total Haber) y filas completas',
    cumple: cuadra,
    detalle: cuadra
      ? `Total Debe $${Math.round(totalDebe).toLocaleString('es-CL')} = Total Haber $${Math.round(totalHaber).toLocaleString('es-CL')}, sin filas incompletas.`
      : `Total Debe: $${Math.round(totalDebe).toLocaleString('es-CL')} vs Total Haber: $${Math.round(totalHaber).toLocaleString('es-CL')}.${hasEmptyInterior ? ' Existen filas sin cuenta o sin monto válido en una sola columna.' : ''}`,
  });

  const expectedEntries = activity.asientosEsperados ?? [];
  let matchedLines = 0;
  let totalExpectedLines = 0;
  let ivaOk = true;
  const missingDetails: string[] = [];

  for (const entry of expectedEntries) {
    for (const expLine of entry.lineas) {
      totalExpectedLines++;
      const found = nonEmptyRows.some((r) => {
        const d = parseChileanNumber(r.debe) ?? 0;
        const h = parseChileanNumber(r.haber) ?? 0;
        const accNorm = normalizeText(r.cuenta);
        const accMatch = expLine.cuentasAceptadas.some(
          (acc) => accNorm.includes(normalizeText(acc)) || normalizeText(acc).includes(accNorm) && accNorm.length >= 4
        );
        const debeMatch = Math.abs(d - expLine.debe) <= 1;
        const haberMatch = Math.abs(h - expLine.haber) <= 1;
        return accMatch && debeMatch && haberMatch;
      });
      if (found) {
        matchedLines++;
      } else {
        const isIvaLine = expLine.cuentasAceptadas.some((c) => normalizeText(c).includes('iva'));
        if (isIvaLine) ivaOk = false;
        missingDetails.push(`Operación ${entry.fecha} (${entry.descripcion}): falta o tiene error en una línea contable.`);
      }
    }
  }

  // Check if IVA lines were checked properly
  const hasAnyIvaExpected = expectedEntries.some((e) =>
    e.lineas.some((l) => l.cuentasAceptadas.some((c) => normalizeText(c).includes('iva')))
  );
  if (hasAnyIvaExpected) {
    items.push({
      criterio: 'Cálculo correcto del IVA 19% (IVA Débito / IVA Crédito) y partidas exentas',
      cumple: ivaOk && nonEmptyRows.length > 0,
      detalle: ivaOk
        ? 'Los montos de IVA Débito e IVA Crédito (19%) coinciden con las operaciones.'
        : 'Revisa los montos o la ubicación (Debe/Haber) de las cuentas de IVA 19% en las operaciones afectas.',
    });
  }

  const allEntriesMatch = totalExpectedLines > 0 && matchedLines === totalExpectedLines;
  items.push({
    criterio: 'Cuentas contables y ubicación Debe / Haber de cada asiento',
    cumple: allEntriesMatch,
    detalle: allEntriesMatch
      ? `Se registraron correctamente las ${totalExpectedLines} líneas contables esperadas.`
      : `Coinciden ${matchedLines} de ${totalExpectedLines} líneas esperadas. ${missingDetails.slice(0, 3).join(' ')}`,
  });

  const rowsWithGlosa = nonEmptyRows.filter((r) => r.glosa.trim().length >= 5);
  const hasGlosas = rowsWithGlosa.length >= Math.min(expectedEntries.length, nonEmptyRows.length) && rowsWithGlosa.length > 0;
  items.push({
    criterio: 'Glosas descriptivas en los asientos contables',
    cumple: hasGlosas,
    detalle: hasGlosas
      ? `Se ingresaron ${rowsWithGlosa.length} glosas descriptivas (la IA evaluará su claridad).`
      : 'Faltan glosas explicativas en uno o más asientos del Libro Diario.',
  });

  const passedCount = items.filter((i) => i.cumple).length;
  const allObjectivePass = items.every((i) => i.cumple);
  const objectiveScore = allObjectivePass ? 100 : Math.min(92, Math.round((passedCount / items.length) * 100));

  return { items, objectiveScore, allObjectivePass, extraNotes };
}

export function validateRemuneraciones(
  activity: Activity,
  input: RemuneracionesInput
): CodeValidationReport {
  const workers = activity.trabajadores ?? [];
  const expectedTotals = activity.totalesAfpEsperados ?? {};
  const items: CodeValidationItem[] = [];

  let ratesCorrect = 0;
  const rateErrors: string[] = [];
  let discountsCorrect = 0;
  const discountErrors: string[] = [];

  for (const w of workers) {
    const rawRate = input.workerRates[w.nombre] ?? '';
    const parsedRate = parseChileanNumber(rawRate);
    // Accept either 11.27 or 0.1127
    const normalizedRate =
      parsedRate !== null && parsedRate < 1 ? parsedRate * 100 : parsedRate;
    if (normalizedRate !== null && Math.abs(normalizedRate - w.tasaEsperada) <= 0.05) {
      ratesCorrect++;
    } else {
      rateErrors.push(`${w.nombre} (AFP ${w.afp})`);
    }

    const rawDisc = input.workerDiscounts[w.nombre] ?? '';
    const parsedDisc = parseChileanNumber(rawDisc);
    if (parsedDisc !== null && Math.abs(parsedDisc - w.descuentoEsperado) <= 1) {
      discountsCorrect++;
    } else {
      discountErrors.push(w.nombre);
    }
  }

  let afpTotalsCorrect = 0;
  const afpNames = Object.keys(expectedTotals);
  const afpErrors: string[] = [];
  for (const afp of afpNames) {
    const parsed = parseChileanNumber(input.afpTotals[afp] ?? '');
    if (parsed !== null && Math.abs(parsed - expectedTotals[afp]) <= 1) {
      afpTotalsCorrect++;
    } else {
      afpErrors.push(afp);
    }
  }

  items.push({
    criterio: 'Asignación del porcentaje de cotización según AFP de cada trabajador',
    cumple: ratesCorrect === workers.length,
    detalle:
      ratesCorrect === workers.length
        ? `Todas las tasas asignadas correctamente (${ratesCorrect}/${workers.length}).`
        : `${ratesCorrect}/${workers.length} correctas. Revisa las tasas de: ${rateErrors.join(', ')}.`,
  });

  items.push({
    criterio: 'Cálculo del monto de descuento AFP por trabajador (Sueldo Base × % AFP)',
    cumple: discountsCorrect === workers.length,
    detalle:
      discountsCorrect === workers.length
        ? `Todos los descuentos individuales son correctos (${discountsCorrect}/${workers.length}).`
        : `${discountsCorrect}/${workers.length} correctos. Revisa el cálculo de: ${discountErrors.join(', ')}.`,
  });

  items.push({
    criterio: 'Total a pagar consolidado por cada AFP',
    cumple: afpTotalsCorrect === afpNames.length,
    detalle:
      afpTotalsCorrect === afpNames.length
        ? `Todos los totales por AFP están cuadrados (${afpTotalsCorrect}/${afpNames.length}).`
        : `${afpTotalsCorrect}/${afpNames.length} correctos. Revisa el total de AFP: ${afpErrors.join(', ')}.`,
  });

  const allObjectivePass = items.every((i) => i.cumple);
  const totalChecks = workers.length * 2 + afpNames.length;
  const totalPassed = ratesCorrect + discountsCorrect + afpTotalsCorrect;
  const objectiveScore = allObjectivePass ? 100 : Math.min(95, Math.round((totalPassed / totalChecks) * 100));

  return { items, objectiveScore, allObjectivePass, extraNotes: [] };
}

export function validateExcelWorkbook(
  activity: Activity,
  wb: ParsedExcelWorkbook
): CodeValidationReport {
  const spec = activity.excelSpec;
  if (!spec) {
    return { items: [], objectiveScore: 0, allObjectivePass: false, extraNotes: [] };
  }

  const items: CodeValidationItem[] = [];
  const extraNotes: string[] = [];

  // Special handling for E10 (Tables & Pivot tables) when uploaded as .xlsx
  if (activity.tipo === 'excel_tabla_dinamica' && wb.source === 'xlsx') {
    const expectedSummary = spec.expectedSummaryByCargo ?? {};
    const allNums = (wb.allTextAndNumbers ?? [])
      .map((v) => (typeof v === 'number' ? v : parseChileanNumber(v)))
      .filter((n): n is number => n !== null);

    items.push({
      criterio: 'Formato de Tabla de Excel aplicado a la nómina de trabajadores',
      cumple: Boolean(wb.hasExcelTable),
      detalle: wb.hasExcelTable
        ? 'Se detectó formato de tabla oficial o filtros estructurados en el archivo Excel.'
        : 'No se detectó una Tabla oficial de Excel (Ctrl+T) en la hoja de trabajadores.',
    });

    const missingCargos: string[] = [];
    for (const [cargo, expectedVal] of Object.entries(expectedSummary)) {
      const foundVal = allNums.some((n) => Math.abs(n - expectedVal) <= 1);
      if (!foundVal) missingCargos.push(cargo);
    }

    items.push({
      criterio: 'Resumen de sueldos agrupado por cargo (Tabla Dinámica o resumen)',
      cumple: missingCargos.length === 0,
      detalle:
        missingCargos.length === 0
          ? `Se encontraron todos los totales esperados por cargo en el libro (${(wb.sheetNames ?? []).join(', ')}).`
          : `No se detectaron los totales exactos esperados para: ${missingCargos.join(', ')}.`,
    });

    const passed = items.filter((i) => i.cumple).length;
    const allPass = items.every((i) => i.cumple);
    return {
      items,
      objectiveScore: allPass ? 100 : Math.round((passed / items.length) * 100),
      allObjectivePass: allPass,
      extraNotes,
    };
  }

  // Standard target-cell validation for E1..E9 (and E10 in-app grid)
  const targetCells = spec.targetCells;
  let valueMatches = 0;
  let formulaMatches = 0;
  let fnMatches = 0;
  let refMatches = 0;
  let exactLookupMatches = 0;

  let totalFormulaRequired = 0;
  let totalFnRequired = 0;
  let totalRefRequired = 0;
  let totalExactLookupRequired = 0;

  const valueErrors: string[] = [];
  const hardcodedErrors: string[] = [];
  const fnErrors: string[] = [];
  const refErrors: string[] = [];
  const exactLookupErrors: string[] = [];

  for (const target of targetCells) {
    const cellKey = target.cell.toUpperCase();
    const cell = wb.cells[cellKey];
    const studentVal = cell?.value ?? null;
    const studentFormula = (cell?.formula ?? '').toUpperCase();

    // 1. Value comparison (tolerance ±1 for numbers, normalized text for strings)
    let valOk = false;
    if (typeof target.expected === 'number') {
      const tol = target.tolerance ?? 1;
      const numVal = typeof studentVal === 'number' ? studentVal : parseChileanNumber(studentVal);
      if (numVal !== null && Math.abs(numVal - target.expected) <= tol) {
        valOk = true;
      } else {
        valueErrors.push(
          `${cellKey} (${target.label}): valor obtenido ${studentVal === null || studentVal === '' ? 'vacío' : studentVal}`
        );
      }
    } else {
      if (normalizeText(studentVal) === normalizeText(target.expected)) {
        valOk = true;
      } else {
        valueErrors.push(
          `${cellKey} (${target.label}): valor obtenido "${studentVal ?? 'vacío'}"`
        );
      }
    }
    if (valOk) valueMatches++;

    // 2. Formula check (no hardcoded numbers)
    if (target.requireFormula) {
      totalFormulaRequired++;
      if (studentFormula.length > 0) {
        formulaMatches++;
      } else {
        hardcodedErrors.push(`${cellKey} (${target.label})`);
      }
    }

    // 3. Required function check (Spanish OR English names)
    if (target.requiredFunctions && target.requiredFunctions.length > 0) {
      totalFnRequired++;
      const hasFn = target.requiredFunctions.some((fn) =>
        studentFormula.includes(fn.toUpperCase() + '(')
      );
      if (hasFn) {
        fnMatches++;
      } else {
        fnErrors.push(`${cellKey} (${target.label})`);
      }
    }

    // 4. Required cell reference check (e.g., E6 referencing F2/F3 rates instead of hardcoding 10%/5%)
    if (target.requireCellRef && target.requireCellRef.length > 0) {
      totalRefRequired++;
      const cleanFormula = studentFormula.replace(/\$/g, '');
      const hasAnyRef = target.requireCellRef.some((ref) => cleanFormula.includes(ref.toUpperCase()));
      if (hasAnyRef) {
        refMatches++;
      } else {
        refErrors.push(cellKey);
      }
    }

    // 5. Exact lookup check for BUSCARV / VLOOKUP (E8)
    if (target.requireExactLookup) {
      totalExactLookupRequired++;
      const hasExact = /(;|,)\s*(FALSO|FALSE|0)\s*\)/i.test(studentFormula);
      if (hasExact) {
        exactLookupMatches++;
      } else {
        exactLookupErrors.push(cellKey);
      }
    }

    // Special pedagogical tip for E7: check if SUMAR.SI sums by column E (% AFP) instead of column D (AFP name)
    if (activity.id === 'E7' && ['B10', 'B11', 'B12'].includes(cellKey)) {
      if (studentFormula.includes('E2:E7') || studentFormula.includes('$E$2:$E$7')) {
        extraNotes.push(
          `En ${cellKey}, el alumno usó el rango de porcentajes (columna E) como criterio en SUMAR.SI en lugar del nombre de la AFP (columna D). Sugiérele sumar por nombre de AFP para evitar fragilidad si dos AFP tienen tasas iguales.`
        );
      }
    }
  }

  items.push({
    criterio: 'Resultados numéricos y textos esperados en las celdas objetivo',
    cumple: valueMatches === targetCells.length,
    detalle:
      valueMatches === targetCells.length
        ? `Todas las celdas coinciden (${valueMatches}/${targetCells.length}).`
        : `${valueMatches}/${targetCells.length} correctas. Diferencias en: ${valueErrors.slice(0, 6).join('; ')}${valueErrors.length > 6 ? ` y ${valueErrors.length - 6} celdas más` : ''}.`,
  });

  if (totalFormulaRequired > 0) {
    items.push({
      criterio: 'Uso de fórmulas dinámicas (sin escribir resultados a mano)',
      cumple: formulaMatches === totalFormulaRequired,
      detalle:
        formulaMatches === totalFormulaRequired
          ? `Todas las celdas objetivo contienen fórmulas (${formulaMatches}/${totalFormulaRequired}).`
          : `Faltan fórmulas en ${hardcodedErrors.length} celdas (posiblemente vacías o escritas a mano): ${hardcodedErrors.slice(0, 5).join(', ')}.`,
    });
  }

  if (totalFnRequired > 0) {
    const fnLabel = (activity.funcionesRequeridas ?? []).filter((_, idx) => idx % 2 === 0).join(' / ') || 'funciones requeridas';
    items.push({
      criterio: `Uso correcto de las funciones solicitadas (${fnLabel})`,
      cumple: fnMatches === totalFnRequired,
      detalle:
        fnMatches === totalFnRequired
          ? `Se emplearon las funciones solicitadas en todas las celdas (${fnMatches}/${totalFnRequired}).`
          : `Falta usar la función pedida en: ${fnErrors.slice(0, 5).join(', ')}.`,
    });
  }

  if (totalRefRequired > 0) {
    items.push({
      criterio: 'Referencia a las celdas de parámetros de tasa (sin escribir % fijo)',
      cumple: refMatches === totalRefRequired,
      detalle:
        refMatches === totalRefRequired
          ? 'Las fórmulas referencian correctamente las celdas de porcentaje.'
          : `En ${refErrors.slice(0, 4).join(', ')} no se detectó referencia a las celdas de tasa del ejercicio.`,
    });
  }

  if (totalExactLookupRequired > 0) {
    items.push({
      criterio: 'Coincidencia exacta configurada en BUSCARV (FALSO o 0)',
      cumple: exactLookupMatches === totalExactLookupRequired,
      detalle:
        exactLookupMatches === totalExactLookupRequired
          ? 'Todas las fórmulas BUSCARV utilizan coincidencia exacta.'
          : `Falta indicar coincidencia exacta en el último argumento de BUSCARV en: ${exactLookupErrors.slice(0, 4).join(', ')}.`,
    });
  }

  const allObjectivePass = items.every((i) => i.cumple);
  const passedItems = items.filter((i) => i.cumple).length;
  const valueWeight = targetCells.length > 0 ? valueMatches / targetCells.length : 0;
  const criteriaWeight = items.length > 0 ? passedItems / items.length : 0;
  const objectiveScore = allObjectivePass
    ? 100
    : Math.min(95, Math.round((valueWeight * 0.55 + criteriaWeight * 0.45) * 100));

  return { items, objectiveScore, allObjectivePass, extraNotes };
}

export function validateWordDocument(
  activity: Activity,
  doc: ParsedWordDocument
): CodeValidationReport {
  return validateWordDocxOoxml(activity, doc);
}
