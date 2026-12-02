import { describe, expect, it } from 'vitest';
import actividadesData from '../../actividades.json';
import { buildInitialGridFromActivity, evaluateExcelGrid } from '../../src/lib/excelEngine';
import { validateClassification, validateExcelWorkbook, validateJournal } from '../../src/lib/validators';
import type { Activity, JournalRowInput } from '../../src/types';

const ACTIVITIES = actividadesData.actividades as Activity[];
const byId = (id: string) => ACTIVITIES.find((a) => a.id === id)!;

describe('actividades.json', () => {
  it('cada actividad de contabilidad y Excel trae los datos que su validador necesita', () => {
    for (const a of ACTIVITIES) {
      if (a.tipo === 'clasificacion' || a.tipo === 'naturaleza') expect(a.cuentas?.length, a.id).toBeGreaterThan(0);
      if (a.tipo === 'libro_diario') expect(a.asientosEsperados?.length, a.id).toBeGreaterThan(0);
      if (a.tipo === 'excel_hoja') expect(a.excelSpec?.targetCells.length, a.id).toBeGreaterThan(0);
      if (a.tipo === 'word_quiz') expect(a.wordQuizSpec, a.id).toBeTruthy();
      expect(a.rubrica.length, a.id).toBeGreaterThan(0);
    }
  });

  it('los asientos esperados del Libro Diario cuadran (Debe = Haber)', () => {
    for (const a of ACTIVITIES.filter((x) => x.tipo === 'libro_diario')) {
      for (const asiento of a.asientosEsperados!) {
        const debe = asiento.lineas.reduce((s, l) => s + l.debe, 0);
        const haber = asiento.lineas.reduce((s, l) => s + l.haber, 0);
        expect(debe, `${a.id} ${asiento.fecha}`).toBe(haber);
      }
    }
  });
});

describe('validateClassification (C1 y C2)', () => {
  for (const id of ['C1', 'C2']) {
    const activity = byId(id);
    const correct = Object.fromEntries(activity.cuentas!.map((c) => [c.nombre, c.esperado]));

    it(`${id}: todas correctas → 100 y aprobado`, () => {
      const r = validateClassification(activity, correct);
      expect(r.allObjectivePass).toBe(true);
      expect(r.objectiveScore).toBe(100);
    });

    it(`${id}: una cuenta equivocada → no aprueba y el puntaje queda bajo 100`, () => {
      const first = activity.cuentas![0];
      const wrongValue = activity.cuentas!.find((c) => c.esperado !== first.esperado)!.esperado;
      const r = validateClassification(activity, { ...correct, [first.nombre]: wrongValue });
      expect(r.allObjectivePass).toBe(false);
      expect(r.objectiveScore).toBeLessThan(100);
      expect(r.items.some((i) => !i.cumple && i.detalle.includes(first.nombre))).toBe(true);
    });

    it(`${id}: cuentas sin responder → no aprueba`, () => {
      const r = validateClassification(activity, {});
      expect(r.allObjectivePass).toBe(false);
      expect(r.items[0].cumple).toBe(false);
    });
  }
});

describe('validateJournal (C3)', () => {
  const activity = byId('C3');
  const correctRows: JournalRowInput[] = activity.asientosEsperados!.flatMap((asiento, i) =>
    asiento.lineas.map((linea, j) => ({
      id: `${i}-${j}`,
      fecha: asiento.fecha,
      cuenta: linea.cuentasAceptadas[0],
      glosa: asiento.descripcion,
      debe: linea.debe ? linea.debe.toLocaleString('es-CL') : '',
      haber: linea.haber ? linea.haber.toLocaleString('es-CL') : '',
    }))
  );

  it('asientos correctos (montos con formato chileno) → aprobado', () => {
    const r = validateJournal(activity, correctRows);
    expect(r.items.filter((i) => !i.cumple)).toEqual([]);
    expect(r.allObjectivePass).toBe(true);
    expect(r.objectiveScore).toBe(100);
  });

  it('IVA mal calculado → falla el criterio de IVA', () => {
    const rows = correctRows.map((r) =>
      /iva d/i.test(r.cuenta) ? { ...r, haber: '20.000' } : r
    );
    const r = validateJournal(activity, rows);
    expect(r.allObjectivePass).toBe(false);
    expect(r.items.find((i) => i.criterio.includes('IVA'))?.cumple).toBe(false);
  });

  it('Debe distinto de Haber → falla la cuadratura', () => {
    const rows = [...correctRows];
    rows[0] = { ...rows[0], debe: '1' };
    const r = validateJournal(activity, rows);
    expect(r.items[0].cumple).toBe(false);
  });

  it('libro vacío → no aprueba', () => {
    expect(validateJournal(activity, []).allObjectivePass).toBe(false);
  });
});

describe('validateExcelWorkbook (E1)', () => {
  const activity = byId('E1');
  const grid = buildInitialGridFromActivity(activity);
  const lastDataRow = activity.excelSpec!.rows.length; // fila 14 = "Total Producto"

  function solved(useFormulas: boolean) {
    const g = { ...grid };
    for (const target of activity.excelSpec!.targetCells) {
      const col = target.cell.replace(/\d+/g, '');
      const row = Number(target.cell.replace(/\D+/g, ''));
      const formula = col === 'G' && row < lastDataRow + 1 ? `=SUMA(B${row}:F${row})` : `=SUMA(${col}2:${col}${lastDataRow})`;
      g[target.cell] = useFormulas ? formula : String(target.expected);
    }
    return validateExcelWorkbook(activity, { source: 'grid', cells: evaluateExcelGrid(g) });
  }

  it('totales con =SUMA(...) → aprobado', () => {
    const r = solved(true);
    expect(r.items.filter((i) => !i.cumple)).toEqual([]);
    expect(r.allObjectivePass).toBe(true);
  });

  it('valores correctos escritos a mano (sin fórmula) → no aprueba', () => {
    expect(solved(false).allObjectivePass).toBe(false);
  });

  it('hoja sin resolver → no aprueba', () => {
    expect(validateExcelWorkbook(activity, { source: 'grid', cells: evaluateExcelGrid(grid) }).allObjectivePass).toBe(false);
  });
});
