import * as XLSX from 'xlsx';
import type { Activity, ParsedExcelCell, ParsedExcelWorkbook } from '../types';

export function colIndexToLetter(index: number): string {
  let result = '';
  let n = index;
  while (n >= 0) {
    result = String.fromCharCode((n % 26) + 65) + result;
    n = Math.floor(n / 26) - 1;
  }
  return result;
}

export function letterToColIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return idx - 1;
}

export function parseCellRef(ref: string): { col: number; row: number } | null {
  const clean = ref.replace(/\$/g, '').trim().toUpperCase();
  const match = clean.match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  return {
    col: letterToColIndex(match[1]),
    row: parseInt(match[2], 10) - 1,
  };
}

export function expandRange(rangeStr: string): string[] {
  const parts = rangeStr.split(':');
  if (parts.length !== 2) return [rangeStr.replace(/\$/g, '').toUpperCase()];
  const start = parseCellRef(parts[0]);
  const end = parseCellRef(parts[1]);
  if (!start || !end) return [];
  const refs: string[] = [];
  const minR = Math.min(start.row, end.row);
  const maxR = Math.max(start.row, end.row);
  const minC = Math.min(start.col, end.col);
  const maxC = Math.max(start.col, end.col);
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      refs.push(`${colIndexToLetter(c)}${r + 1}`);
    }
  }
  return refs;
}

export function normalizeText(val: unknown): string {
  return String(val ?? '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

export function parseChileanNumber(raw: unknown): number | null {
  if (typeof raw === 'number' && !Number.isNaN(raw)) return raw;
  if (typeof raw !== 'string') return null;
  let s = raw.trim();
  if (!s) return null;
  const isPct = s.endsWith('%');
  if (isPct) s = s.slice(0, -1).trim();
  s = s.replace(/\$/g, '').replace(/\s+/g, '');

  // Handle Chilean thousands '.' and decimal ','
  if (s.includes(',') && s.includes('.')) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (s.includes(',')) {
    // If single comma with 1-4 decimals, treat as decimal separator
    const parts = s.split(',');
    if (parts.length === 2 && parts[1].length <= 4) {
      s = `${parts[0]}.${parts[1]}`;
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (/^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) {
    // Chilean thousands dots like 100.000, -2.000 or -1.234.567
    s = s.replace(/\./g, '');
  }

  const num = Number(s);
  if (Number.isNaN(num)) return null;
  return isPct ? num / 100 : num;
}

/**
 * Splits function arguments respecting quotes and nested parentheses.
 * Supports both semicolon (Chilean Excel) and comma separators.
 */
function splitFormulaArgs(argString: string): string[] {
  const args: string[] = [];
  let current = '';
  let depth = 0;
  let inQuotes = false;

  // Detect whether semicolons exist at top level; if so, split by ';', else by ','
  let hasTopSemicolon = false;
  for (let i = 0; i < argString.length; i++) {
    const ch = argString[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (ch === ';' && depth === 0) {
        hasTopSemicolon = true;
        break;
      }
    }
  }

  const sep = hasTopSemicolon ? ';' : ',';
  depth = 0;
  inQuotes = false;
  for (let i = 0; i < argString.length; i++) {
    const ch = argString[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth++;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth--;
      current += ch;
    } else if (!inQuotes && depth === 0 && ch === sep) {
      args.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim().length > 0 || args.length > 0) {
    args.push(current.trim());
  }
  return args;
}

function matchesCriterion(cellVal: string | number | null, criterionVal: string | number | null): boolean {
  const critStr = String(criterionVal ?? '').trim();
  const opMatch = critStr.match(/^(>=|<=|<>|>|<|=)(.*)$/);
  if (opMatch) {
    const op = opMatch[1];
    const rhsRaw = opMatch[2].trim();
    const rhsNum = parseChileanNumber(rhsRaw);
    const lhsNum = typeof cellVal === 'number' ? cellVal : parseChileanNumber(cellVal);
    if (rhsNum !== null && lhsNum !== null) {
      switch (op) {
        case '>=': return lhsNum >= rhsNum;
        case '<=': return lhsNum <= rhsNum;
        case '<>': return lhsNum !== rhsNum;
        case '>': return lhsNum > rhsNum;
        case '<': return lhsNum < rhsNum;
        case '=': return lhsNum === rhsNum;
      }
    }
    const lhsNorm = normalizeText(cellVal);
    const rhsNorm = normalizeText(rhsRaw);
    if (op === '<>') return lhsNorm !== rhsNorm;
    if (op === '=') return lhsNorm === rhsNorm;
    return false;
  }

  const critNum = typeof criterionVal === 'number' ? criterionVal : parseChileanNumber(critStr);
  const valNum = typeof cellVal === 'number' ? cellVal : parseChileanNumber(cellVal);
  if (critNum !== null && valNum !== null && critStr !== '') {
    return Math.abs(valNum - critNum) < 1e-6;
  }
  return normalizeText(cellVal) === normalizeText(critStr);
}

/**
 * Evaluates a spreadsheet map of raw inputs (values or formulas starting with '=')
 * supporting Chilean Spanish and English Excel functions.
 */
export function evaluateExcelGrid(rawGrid: Record<string, string>): Record<string, ParsedExcelCell> {
  const cache: Record<string, string | number | null> = {};
  const visiting = new Set<string>();

  function getCellVal(ref: string): string | number | null {
    const key = ref.replace(/\$/g, '').toUpperCase();
    if (key in cache) return cache[key];
    if (visiting.has(key)) return '#REF!';
    visiting.add(key);

    const raw = (rawGrid[key] ?? '').trim();
    let result: string | number | null = null;
    if (!raw) {
      result = '';
    } else if (raw.startsWith('=')) {
      result = evalExpression(raw.slice(1).trim());
    } else {
      const n = parseChileanNumber(raw);
      result = n !== null ? n : raw;
    }

    visiting.delete(key);
    cache[key] = result;
    return result;
  }

  function evalExpression(expr: string): string | number | null {
    const trimmed = expr.trim();
    if (!trimmed) return '';

    // String literal
    if (trimmed.startsWith('"') && trimmed.endsWith('"') && isSingleQuotedLiteral(trimmed)) {
      return trimmed.slice(1, -1).replace(/""/g, '"');
    }

    // Boolean literals
    const upperTrim = trimmed.toUpperCase();
    if (upperTrim === 'VERDADERO' || upperTrim === 'TRUE') return 1;
    if (upperTrim === 'FALSO' || upperTrim === 'FALSE') return 0;

    // Strip outer wrapping parentheses if they wrap the whole expression
    if (trimmed.startsWith('(') && trimmed.endsWith(')') && wrapsEntireExpression(trimmed)) {
      return evalExpression(trimmed.slice(1, -1));
    }

    // Comparison operators at top level (=, <>, >=, <=, >, <)
    const cmpSplit = findTopLevelComparison(trimmed);
    if (cmpSplit) {
      const left = evalExpression(cmpSplit.left);
      const right = evalExpression(cmpSplit.right);
      const lNum = typeof left === 'number' ? left : parseChileanNumber(left);
      const rNum = typeof right === 'number' ? right : parseChileanNumber(right);
      const bothNum = lNum !== null && rNum !== null && String(left).trim() !== '' && String(right).trim() !== '';
      let truth = false;
      if (bothNum) {
        if (cmpSplit.op === '=') truth = Math.abs(lNum - rNum) < 1e-9;
        else if (cmpSplit.op === '<>') truth = Math.abs(lNum - rNum) >= 1e-9;
        else if (cmpSplit.op === '>=') truth = lNum >= rNum;
        else if (cmpSplit.op === '<=') truth = lNum <= rNum;
        else if (cmpSplit.op === '>') truth = lNum > rNum;
        else if (cmpSplit.op === '<') truth = lNum < rNum;
      } else {
        const lStr = normalizeText(left);
        const rStr = normalizeText(right);
        if (cmpSplit.op === '=') truth = lStr === rStr;
        else if (cmpSplit.op === '<>') truth = lStr !== rStr;
        else if (cmpSplit.op === '>') truth = lStr > rStr;
        else if (cmpSplit.op === '<') truth = lStr < rStr;
        else if (cmpSplit.op === '>=') truth = lStr >= rStr;
        else if (cmpSplit.op === '<=') truth = lStr <= rStr;
      }
      return truth ? 1 : 0;
    }

    // String concatenation '&' at top level
    const ampParts = splitTopLevelOperator(trimmed, '&');
    if (ampParts.length > 1) {
      return ampParts.map((p) => String(evalExpression(p) ?? '')).join('');
    }

    // Addition / Subtraction at top level
    const addSplit = findLastTopLevelAddSub(trimmed);
    if (addSplit) {
      const l = toNumeric(evalExpression(addSplit.left));
      const r = toNumeric(evalExpression(addSplit.right));
      return addSplit.op === '+' ? l + r : l - r;
    }

    // Multiplication / Division at top level
    const mulSplit = findLastTopLevelMulDiv(trimmed);
    if (mulSplit) {
      const l = toNumeric(evalExpression(mulSplit.left));
      const r = toNumeric(evalExpression(mulSplit.right));
      if (mulSplit.op === '*') return l * r;
      return r === 0 ? '#DIV/0!' : l / r;
    }

    // Function call NAME(...)
    const fnMatch = trimmed.match(/^([A-ZÁÉÍÓÚÑ0-9_.]+)\(([\s\S]*)\)$/i);
    if (fnMatch) {
      const fnName = fnMatch[1].toUpperCase();
      const args = splitFormulaArgs(fnMatch[2]);
      return evalFunction(fnName, args);
    }

    // Single cell reference
    if (/^\$?[A-Z]+\$?\d+$/i.test(trimmed)) {
      return getCellVal(trimmed);
    }

    // Percentage or numeric literal (supporting Chilean decimal comma like 1,19 or 10,58%)
    const num = parseChileanNumber(trimmed);
    if (num !== null) return num;

    return '#ERROR!';
  }

  function toNumeric(v: string | number | null): number {
    if (typeof v === 'number') return v;
    const parsed = parseChileanNumber(v);
    return parsed ?? 0;
  }

  function evalFunction(fnName: string, args: string[]): string | number | null {
    switch (fnName) {
      case 'SUMA':
      case 'SUM': {
        let total = 0;
        for (const arg of args) {
          if (arg.includes(':')) {
            for (const ref of expandRange(arg)) {
              const v = getCellVal(ref);
              if (typeof v === 'number') total += v;
            }
          } else {
            const v = evalExpression(arg);
            if (typeof v === 'number') total += v;
          }
        }
        return total;
      }

      case 'PROMEDIO':
      case 'AVERAGE': {
        let total = 0;
        let count = 0;
        for (const arg of args) {
          const refs = arg.includes(':') ? expandRange(arg) : [arg];
          for (const item of refs) {
            const v = arg.includes(':') ? getCellVal(item) : evalExpression(item);
            if (typeof v === 'number') {
              total += v;
              count++;
            }
          }
        }
        return count > 0 ? total / count : 0;
      }

      case 'CONTAR':
      case 'COUNT': {
        let count = 0;
        for (const arg of args) {
          const refs = arg.includes(':') ? expandRange(arg) : [arg];
          for (const ref of refs) {
            const v = arg.includes(':') ? getCellVal(ref) : evalExpression(ref);
            if (typeof v === 'number' && !Number.isNaN(v)) count++;
          }
        }
        return count;
      }

      case 'CONTARA':
      case 'COUNTA': {
        let count = 0;
        for (const arg of args) {
          const refs = arg.includes(':') ? expandRange(arg) : [arg];
          for (const ref of refs) {
            const v = arg.includes(':') ? getCellVal(ref) : evalExpression(ref);
            if (v !== null && v !== '') count++;
          }
        }
        return count;
      }

      case 'CONTAR.BLANCO':
      case 'COUNTBLANK': {
        let count = 0;
        for (const arg of args) {
          const refs = arg.includes(':') ? expandRange(arg) : [arg];
          for (const ref of refs) {
            const v = getCellVal(ref);
            if (v === null || v === '') count++;
          }
        }
        return count;
      }

      case 'SUMAR.SI':
      case 'SUMIF': {
        if (args.length < 2) return '#ERROR!';
        const critRange = expandRange(args[0]);
        const criterion = evalExpression(args[1]);
        const sumRange = args[2] ? expandRange(args[2]) : critRange;
        let total = 0;
        for (let i = 0; i < critRange.length; i++) {
          if (matchesCriterion(getCellVal(critRange[i]), criterion)) {
            const sv = getCellVal(sumRange[i] ?? critRange[i]);
            if (typeof sv === 'number') total += sv;
          }
        }
        return total;
      }

      case 'CONTAR.SI':
      case 'COUNTIF': {
        if (args.length < 2) return '#ERROR!';
        const range = expandRange(args[0]);
        const criterion = evalExpression(args[1]);
        let count = 0;
        for (const ref of range) {
          if (matchesCriterion(getCellVal(ref), criterion)) count++;
        }
        return count;
      }

      case 'CONTAR.SI.CONJUNTO':
      case 'COUNTIFS': {
        if (args.length < 2 || args.length % 2 !== 0) return '#ERROR!';
        const pairs: { refs: string[]; crit: string | number | null }[] = [];
        for (let i = 0; i < args.length; i += 2) {
          pairs.push({
            refs: expandRange(args[i]),
            crit: evalExpression(args[i + 1]),
          });
        }
        const len = pairs[0].refs.length;
        let count = 0;
        for (let idx = 0; idx < len; idx++) {
          let allMatch = true;
          for (const pair of pairs) {
            if (!matchesCriterion(getCellVal(pair.refs[idx]), pair.crit)) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) count++;
        }
        return count;
      }

      case 'SUMAR.SI.CONJUNTO':
      case 'SUMIFS': {
        if (args.length < 3 || args.length % 2 === 0) return '#ERROR!';
        const sumRefs = expandRange(args[0]);
        const pairs: { refs: string[]; crit: string | number | null }[] = [];
        for (let i = 1; i < args.length; i += 2) {
          pairs.push({
            refs: expandRange(args[i]),
            crit: evalExpression(args[i + 1]),
          });
        }
        let total = 0;
        for (let idx = 0; idx < sumRefs.length; idx++) {
          let allMatch = true;
          for (const pair of pairs) {
            if (!matchesCriterion(getCellVal(pair.refs[idx]), pair.crit)) {
              allMatch = false;
              break;
            }
          }
          if (allMatch) {
            const sv = getCellVal(sumRefs[idx]);
            if (typeof sv === 'number') total += sv;
          }
        }
        return total;
      }

      case 'SI':
      case 'IF': {
        if (args.length < 2) return '#ERROR!';
        const cond = evalExpression(args[0]);
        const isTrue = cond === 1 || cond === 'VERDADERO' || cond === 'TRUE' || (typeof cond === 'number' && cond !== 0);
        if (isTrue) return evalExpression(args[1]);
        return args[2] !== undefined ? evalExpression(args[2]) : 0;
      }

      case 'BUSCARV':
      case 'VLOOKUP': {
        if (args.length < 3) return '#ERROR!';
        const lookupVal = evalExpression(args[0]);
        const parts = args[1].split(':');
        if (parts.length !== 2) return '#REF!';
        const start = parseCellRef(parts[0]);
        const end = parseCellRef(parts[1]);
        if (!start || !end) return '#REF!';
        const colIdx = Math.round(toNumeric(evalExpression(args[2])));
        if (colIdx < 1 || start.col + colIdx - 1 > end.col) return '#REF!';
        const exactArg = args[3] ? args[3].trim().toUpperCase() : 'TRUE';
        const exactMatch = exactArg === '0' || exactArg === 'FALSO' || exactArg === 'FALSE';

        const lookupNorm = normalizeText(lookupVal);
        if (exactMatch) {
          for (let r = start.row; r <= end.row; r++) {
            const keyRef = `${colIndexToLetter(start.col)}${r + 1}`;
            const candidate = getCellVal(keyRef);
            if (normalizeText(candidate) === lookupNorm) {
              const targetRef = `${colIndexToLetter(start.col + colIdx - 1)}${r + 1}`;
              return getCellVal(targetRef);
            }
          }
          return '#N/A';
        } else {
          // Approximate match behavior (can return wrong row if unsorted, just like Excel)
          let lastRow = start.row;
          for (let r = start.row; r <= end.row; r++) {
            const keyRef = `${colIndexToLetter(start.col)}${r + 1}`;
            const candidate = normalizeText(getCellVal(keyRef));
            if (candidate <= lookupNorm) lastRow = r;
          }
          const targetRef = `${colIndexToLetter(start.col + colIdx - 1)}${lastRow + 1}`;
          return getCellVal(targetRef);
        }
      }

      case 'CONCATENAR':
      case 'CONCAT':
      case 'CONCATENATE': {
        return args.map((a) => String(evalExpression(a) ?? '')).join('');
      }

      case 'EXTRAE':
      case 'MID': {
        if (args.length < 3) return '#ERROR!';
        const text = String(evalExpression(args[0]) ?? '');
        const startPos = Math.max(1, Math.round(toNumeric(evalExpression(args[1]))));
        const numChars = Math.max(0, Math.round(toNumeric(evalExpression(args[2]))));
        return text.substring(startPos - 1, startPos - 1 + numChars);
      }

      case 'REDONDEAR':
      case 'ROUND': {
        if (args.length < 2) return '#ERROR!';
        const val = toNumeric(evalExpression(args[0]));
        const digits = Math.round(toNumeric(evalExpression(args[1])));
        const factor = Math.pow(10, digits);
        return Math.round(val * factor) / factor;
      }

      default:
        return '#NAME?';
    }
  }

  const out: Record<string, ParsedExcelCell> = {};
  for (const [cellKey, rawInput] of Object.entries(rawGrid)) {
    const trimmed = (rawInput ?? '').trim();
    const val = getCellVal(cellKey);
    out[cellKey] = {
      rawInput: trimmed,
      formula: trimmed.startsWith('=') ? trimmed.slice(1).trim() : undefined,
      value: val,
    };
  }
  return out;
}

function isSingleQuotedLiteral(str: string): boolean {
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    if (str[i] === '"') {
      if (inQuotes && str[i + 1] === '"') {
        i++;
      } else {
        inQuotes = !inQuotes;
        if (!inQuotes && i < str.length - 1) return false;
      }
    }
  }
  return !inQuotes;
}

function wrapsEntireExpression(str: string): boolean {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') {
        depth--;
        if (depth === 0 && i < str.length - 1) return false;
      }
    }
  }
  return depth === 0;
}

function findTopLevelComparison(expr: string): { left: string; op: string; right: string } | null {
  let depth = 0;
  let inQuotes = false;
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0) {
        const two = expr.slice(i, i + 2);
        if (two === '>=' || two === '<=' || two === '<>') {
          return { left: expr.slice(0, i), op: two, right: expr.slice(i + 2) };
        }
        if (ch === '=' || ch === '>' || ch === '<') {
          return { left: expr.slice(0, i), op: ch, right: expr.slice(i + 1) };
        }
      }
    }
  }
  return null;
}

function splitTopLevelOperator(expr: string, op: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let inQuotes = false;
  let current = '';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
      current += ch;
    } else if (!inQuotes && ch === '(') {
      depth++;
      current += ch;
    } else if (!inQuotes && ch === ')') {
      depth--;
      current += ch;
    } else if (!inQuotes && depth === 0 && ch === op) {
      parts.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts;
}

function findLastTopLevelAddSub(expr: string): { left: string; op: '+' | '-'; right: string } | null {
  let depth = 0;
  let inQuotes = false;
  let lastIdx = -1;
  let lastOp: '+' | '-' = '+';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && (ch === '+' || ch === '-') && i > 0) {
        const prev = expr.slice(0, i).trim().slice(-1);
        if (prev && !['+', '-', '*', '/', '(', ';', ',', '=', '<', '>'].includes(prev)) {
          lastIdx = i;
          lastOp = ch;
        }
      }
    }
  }
  if (lastIdx === -1) return null;
  return { left: expr.slice(0, lastIdx), op: lastOp, right: expr.slice(lastIdx + 1) };
}

function findLastTopLevelMulDiv(expr: string): { left: string; op: '*' | '/'; right: string } | null {
  let depth = 0;
  let inQuotes = false;
  let lastIdx = -1;
  let lastOp: '*' | '/' = '*';
  for (let i = 0; i < expr.length; i++) {
    const ch = expr[i];
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes) {
      if (ch === '(') depth++;
      else if (ch === ')') depth--;
      else if (depth === 0 && (ch === '*' || ch === '/') && i > 0) {
        lastIdx = i;
        lastOp = ch;
      }
    }
  }
  if (lastIdx === -1) return null;
  return { left: expr.slice(0, lastIdx), op: lastOp, right: expr.slice(lastIdx + 1) };
}

/**
 * Generates and downloads a real .xlsx template using SheetJS for the given Excel activity.
 */
export function downloadExcelTemplate(activity: Activity): void {
  if (!activity.excelSpec) return;
  const aoa: (string | number)[][] = [
    activity.excelSpec.headers,
    ...activity.excelSpec.rows,
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);

  // Set clean column widths
  ws['!cols'] = activity.excelSpec.headers.map((h) => ({
    wch: Math.max(16, h.length + 6),
  }));

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, activity.excelSpec.sheetName || 'Ejercicio');
  const safeId = activity.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  XLSX.writeFile(wb, `Practica_Administrativa_${safeId}.xlsx`);
}

const MAX_EXCEL_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

/**
 * Parses an uploaded .xlsx or .xls file using SheetJS, preserving formulas (cell.f) and values (cell.v).
 */
export async function parseUploadedExcelFile(file: File): Promise<ParsedExcelWorkbook> {
  if (file.size > MAX_EXCEL_FILE_SIZE_BYTES) {
    throw new Error('El archivo es demasiado grande (máximo 5 MB).');
  }

  const lowerName = (file.name || '').toLowerCase();
  if (!lowerName.endsWith('.xlsx') && !lowerName.endsWith('.xls')) {
    throw new Error('Solo se aceptan archivos Excel (.xlsx o .xls).');
  }

  const invalidFileMessage = 'No se pudo leer el archivo. Verifica que sea un Excel válido.';

  let workbook: XLSX.WorkBook;
  try {
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    if (bytes.length === 0) {
      throw new Error(invalidFileMessage);
    }
    // Real .xlsx files are ZIP archives starting with "PK" (0x50 0x4B)
    if (lowerName.endsWith('.xlsx') && (bytes.length < 4 || bytes[0] !== 0x50 || bytes[1] !== 0x4b)) {
      throw new Error(invalidFileMessage);
    }
    workbook = XLSX.read(buffer, {
      type: 'array',
      cellFormula: true,
      cellNF: true,
      cellStyles: false,
    });
  } catch {
    throw new Error(invalidFileMessage);
  }

  const firstSheetName = workbook?.SheetNames?.[0];
  const firstSheet = firstSheetName ? workbook.Sheets?.[firstSheetName] : undefined;
  if (!firstSheetName || !firstSheet) {
    throw new Error(invalidFileMessage);
  }
  const cells: Record<string, ParsedExcelCell> = {};
  const allTextAndNumbers: (string | number)[] = [];
  let hasExcelTable = false;

  // Check all sheets for Excel Tables (!tables or autofilter) and collect values for E10 pivot check
  for (const name of workbook.SheetNames) {
    const ws = workbook.Sheets[name] as XLSX.WorkSheet & { '!tables'?: unknown[] };
    if (Array.isArray(ws['!tables']) && ws['!tables'].length > 0) {
      hasExcelTable = true;
    }
    if (ws['!autofilter']) {
      hasExcelTable = true;
    }
    for (const key of Object.keys(ws)) {
      if (key.startsWith('!')) continue;
      const cell = ws[key] as XLSX.CellObject;
      if (cell.v !== undefined && cell.v !== null && cell.v !== '') {
        allTextAndNumbers.push(typeof cell.v === 'number' ? cell.v : String(cell.v));
      }
    }
  }

  // Extract cells from the primary sheet
  const rawGridFallback: Record<string, string> = {};
  for (const key of Object.keys(firstSheet)) {
    if (key.startsWith('!')) continue;
    const cell = firstSheet[key] as XLSX.CellObject;
    const formula = typeof cell.f === 'string' && cell.f.trim() ? cell.f.trim() : undefined;
    const rawVal = cell.v !== undefined ? cell.v : null;
    rawGridFallback[key.toUpperCase()] = formula ? `=${formula}` : String(rawVal ?? '');
    cells[key.toUpperCase()] = {
      rawInput: formula ? `=${formula}` : String(rawVal ?? ''),
      formula,
      value: typeof rawVal === 'number' || typeof rawVal === 'string' ? rawVal : null,
    };
  }

  // If Excel saved formulas without cached values, evaluate them with our engine
  const needsEval = Object.values(cells).some((c) => c.formula && (c.value === null || c.value === ''));
  if (needsEval) {
    const evaluated = evaluateExcelGrid(rawGridFallback);
    for (const [k, evCell] of Object.entries(evaluated)) {
      if (cells[k] && (cells[k].value === null || cells[k].value === '')) {
        cells[k].value = evCell.value;
      }
    }
  }

  return {
    source: 'xlsx',
    fileName: file.name,
    cells,
    hasExcelTable,
    sheetNames: workbook.SheetNames,
    allTextAndNumbers,
  };
}

export function buildInitialGridFromActivity(activity: Activity): Record<string, string> {
  const grid: Record<string, string> = {};
  if (!activity.excelSpec) return grid;
  activity.excelSpec.headers.forEach((h, cIdx) => {
    grid[`${colIndexToLetter(cIdx)}1`] = String(h ?? '');
  });
  activity.excelSpec.rows.forEach((row, rIdx) => {
    row.forEach((val, cIdx) => {
      const ref = `${colIndexToLetter(cIdx)}${rIdx + 2}`;
      grid[ref] = val === '' || val === null || val === undefined ? '' : String(val);
    });
  });
  return grid;
}
