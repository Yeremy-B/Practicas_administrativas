import { describe, expect, it } from 'vitest';
import {
  colIndexToLetter,
  evaluateExcelGrid,
  expandRange,
  letterToColIndex,
  parseCellRef,
  parseChileanNumber,
} from '../../src/lib/excelEngine';

function value(grid: Record<string, string>, ref: string) {
  return evaluateExcelGrid(grid)[ref]?.value;
}

describe('referencias de celdas', () => {
  it('convierte columnas a letras y viceversa', () => {
    expect(colIndexToLetter(0)).toBe('A');
    expect(colIndexToLetter(25)).toBe('Z');
    expect(colIndexToLetter(26)).toBe('AA');
    expect(letterToColIndex('A')).toBe(0);
    expect(letterToColIndex('AA')).toBe(26);
    // Índices desde 0: C7 → columna 2, fila 6.
    expect(parseCellRef('C7')).toEqual({ col: 2, row: 6 });
    expect(parseCellRef('$B$3')).toEqual({ col: 1, row: 2 });
    expect(parseCellRef('no-es-celda')).toBeNull();
  });

  it('expande rangos', () => {
    expect(expandRange('A1:B2')).toEqual(expect.arrayContaining(['A1', 'A2', 'B1', 'B2']));
    expect(expandRange('A1:B2')).toHaveLength(4);
  });
});

describe('parseChileanNumber', () => {
  it('entiende el formato chileno de miles y decimales', () => {
    expect(parseChileanNumber('1.234.567')).toBe(1234567);
    expect(parseChileanNumber('$ 1.190')).toBe(1190);
    expect(parseChileanNumber('758,1')).toBeCloseTo(758.1);
    expect(parseChileanNumber('1.234,5')).toBeCloseTo(1234.5);
    expect(parseChileanNumber(42)).toBe(42);
  });

  it('devuelve null para textos que no son números', () => {
    expect(parseChileanNumber('')).toBeNull();
    expect(parseChileanNumber('hola')).toBeNull();
    expect(parseChileanNumber(undefined)).toBeNull();
  });
});

describe('evaluateExcelGrid', () => {
  const base = { A1: '10', A2: '20', A3: '30', B1: '5' };

  it('calcula SUMA en español y SUM en inglés', () => {
    expect(value({ ...base, C1: '=SUMA(A1:A3)' }, 'C1')).toBe(60);
    expect(value({ ...base, C1: '=SUM(A1:A3)' }, 'C1')).toBe(60);
  });

  it('respeta la precedencia de operadores y los porcentajes', () => {
    expect(value({ ...base, C1: '=A1+A2*B1' }, 'C1')).toBe(110);
    expect(value({ ...base, C1: '=(A1+A2)*B1' }, 'C1')).toBe(150);
    expect(value({ A1: '1000', C1: '=A1*19%' }, 'C1')).toBeCloseTo(190);
  });

  it('acepta decimales con coma en las fórmulas, como en Excel en español', () => {
    expect(value({ A1: '1190', C1: '=A1/1,19' }, 'C1')).toBeCloseTo(1000);
  });

  it('evalúa SI y CONTAR.SI / SUMAR.SI', () => {
    expect(value({ ...base, C1: '=SI(A1>5;"Alto";"Bajo")' }, 'C1')).toBe('Alto');
    expect(value({ ...base, C1: '=CONTAR.SI(A1:A3;">15")' }, 'C1')).toBe(2);
    expect(value({ ...base, C1: '=SUMAR.SI(A1:A3;">15")' }, 'C1')).toBe(50);
  });

  it('BUSCARV con coincidencia exacta', () => {
    const grid = {
      A1: 'CABQ-140', B1: 'Martensen',
      A2: 'CACC-228', B2: 'Star',
      D1: 'CACC-228',
      E1: '=BUSCARV(D1;A1:B2;2;FALSO)',
    };
    expect(value(grid, 'E1')).toBe('Star');
  });

  it('no se cuelga con referencias circulares', () => {
    const result = evaluateExcelGrid({ A1: '=B1', B1: '=A1' });
    expect(typeof result.A1.value === 'string' || result.A1.value === null).toBe(true);
  });
});
