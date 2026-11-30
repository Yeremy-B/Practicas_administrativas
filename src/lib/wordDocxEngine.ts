import JSZip from 'jszip';
import {
  AlignmentType,
  BorderStyle,
  Document,
  Packer,
  Paragraph,
  Table,
  TableCell,
  TableRow,
  TextRun,
  UnderlineType,
  WidthType,
} from 'docx';
import type {
  Activity,
  CodeValidationItem,
  CodeValidationReport,
  DocxParagraphInfo,
  DocxRunInfo,
  DocxStyleResolved,
  DocxTableCellInfo,
  DocxTableInfo,
  ParsedWordDocument,
} from '../types';
import { normalizeText } from './excelEngine';

const W_NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const TWIPS_PER_CM = 567; // 1 cm = 567 twips per specification

export const CONSEJOS_TACAL: string[] = [
  'Guarda siempre en dos formatos: .docx editable (F12) y PDF para enviar (Archivo > Exportar).',
  'Al copiar desde internet o un correo, pega sin formato con Ctrl+Alt+V para no descuadrar tu informe.',
  'Activa la Regla (Vista > Regla) antes de maquetar para ver márgenes y sangrías.',
  'Doble clic en la brocha de Copiar formato la deja activa para varios textos. Sales con Esc.',
  'Nunca separes párrafos con doble Enter: usa Espaciado posterior de 8 a 12 pt.',
  'Si siempre usas Carta, márgenes 2,5 / 3,0 y Arial 11, usa "Establecer como predeterminado".',
  'Antes de imprimir: revisa márgenes, F7 y vista previa con Ctrl+P.',
  'Si Word se cierra solo: Archivo > Información > Administrar documento > Recuperar documentos no guardados.',
];

export function getRandomConsejoTacal(): string {
  return CONSEJOS_TACAL[Math.floor(Math.random() * CONSEJOS_TACAL.length)];
}

function twipsToCm(twips: number | null): number | null {
  if (twips === null || Number.isNaN(twips)) return null;
  return Number((twips / TWIPS_PER_CM).toFixed(2));
}

function getAttr(el: Element | null, localName: string): string | null {
  if (!el) return null;
  return (
    el.getAttributeNS(W_NS, localName) ??
    el.getAttribute(`w:${localName}`) ??
    el.getAttribute(localName)
  );
}

function getNumAttr(el: Element | null, localName: string): number | null {
  const v = getAttr(el, localName);
  if (v === null || v === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

function getDirectChild(parent: Element | null, localName: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.childNodes.length; i++) {
    const node = parent.childNodes[i];
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.localName === localName) return el;
    }
  }
  return null;
}

function getDirectChildren(parent: Element | null, localName: string): Element[] {
  if (!parent) return [];
  const list: Element[] = [];
  for (let i = 0; i < parent.childNodes.length; i++) {
    const node = parent.childNodes[i];
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      if (el.localName === localName) list.push(el);
    }
  }
  return list;
}

function parseBoolToggle(el: Element | null): boolean | null {
  if (!el) return null;
  const val = getAttr(el, 'val');
  if (val === null || val === '') return true;
  const lower = val.toLowerCase();
  if (lower === '0' || lower === 'false' || lower === 'none') return false;
  return true;
}

function normalizeJc(val: string | null): 'left' | 'center' | 'right' | 'both' | null {
  if (!val) return null;
  const lower = val.toLowerCase();
  if (lower === 'left' || lower === 'start') return 'left';
  if (lower === 'center') return 'center';
  if (lower === 'right' || lower === 'end') return 'right';
  if (lower === 'both' || lower === 'distribute') return 'both';
  return null;
}

interface RawPPr {
  styleId: string | null;
  jc: 'left' | 'center' | 'right' | 'both' | null;
  line: number | null;
  lineRule: string | null;
  before: number | null;
  after: number | null;
  firstLine: number | null;
  hanging: number | null;
  leftInd: number | null;
  numId: string | null;
}

interface RawRPr {
  font: string | null;
  sz: number | null;
  color: string | null;
  bold: boolean | null;
  italic: boolean | null;
  underline: boolean | null;
  highlight: string | null;
  caps: boolean | null;
}

function parsePPr(pPr: Element | null): RawPPr {
  if (!pPr) {
    return {
      styleId: null,
      jc: null,
      line: null,
      lineRule: null,
      before: null,
      after: null,
      firstLine: null,
      hanging: null,
      leftInd: null,
      numId: null,
    };
  }
  const pStyle = getDirectChild(pPr, 'pStyle');
  const jcEl = getDirectChild(pPr, 'jc');
  const spacing = getDirectChild(pPr, 'spacing');
  const ind = getDirectChild(pPr, 'ind');
  const numPr = getDirectChild(pPr, 'numPr');
  const numIdEl = numPr ? getDirectChild(numPr, 'numId') : null;

  return {
    styleId: getAttr(pStyle, 'val'),
    jc: normalizeJc(getAttr(jcEl, 'val')),
    line: getNumAttr(spacing, 'line'),
    lineRule: getAttr(spacing, 'lineRule'),
    before: getNumAttr(spacing, 'before'),
    after: getNumAttr(spacing, 'after'),
    firstLine: getNumAttr(ind, 'firstLine'),
    hanging: getNumAttr(ind, 'hanging'),
    leftInd: getNumAttr(ind, 'left') ?? getNumAttr(ind, 'start'),
    numId: getAttr(numIdEl, 'val'),
  };
}

function parseRPr(rPr: Element | null): RawRPr {
  if (!rPr) {
    return {
      font: null,
      sz: null,
      color: null,
      bold: null,
      italic: null,
      underline: null,
      highlight: null,
      caps: null,
    };
  }
  const rFonts = getDirectChild(rPr, 'rFonts');
  const szEl = getDirectChild(rPr, 'sz');
  const colorEl = getDirectChild(rPr, 'color');
  const bEl = getDirectChild(rPr, 'b');
  const iEl = getDirectChild(rPr, 'i');
  const uEl = getDirectChild(rPr, 'u');
  const highlightEl = getDirectChild(rPr, 'highlight');
  const capsEl = getDirectChild(rPr, 'caps');

  const font =
    getAttr(rFonts, 'ascii') ??
    getAttr(rFonts, 'hAnsi') ??
    getAttr(rFonts, 'cs') ??
    null;

  const rawColor = getAttr(colorEl, 'val');
  const color = rawColor && rawColor.toLowerCase() !== 'auto' ? rawColor.toUpperCase() : rawColor ? 'AUTO' : null;

  const uVal = getAttr(uEl, 'val');
  let underline: boolean | null = null;
  if (uEl) {
    underline = uVal === null || (uVal.toLowerCase() !== 'none' && uVal !== '0' && uVal.toLowerCase() !== 'false');
  }

  return {
    font,
    sz: getNumAttr(szEl, 'val'),
    color,
    bold: parseBoolToggle(bEl),
    italic: parseBoolToggle(iEl),
    underline,
    highlight: getAttr(highlightEl, 'val')?.toLowerCase() ?? null,
    caps: parseBoolToggle(capsEl),
  };
}

function mergePPr(base: RawPPr, override: RawPPr): RawPPr {
  return {
    styleId: override.styleId ?? base.styleId,
    jc: override.jc ?? base.jc,
    line: override.line ?? base.line,
    lineRule: override.lineRule ?? base.lineRule,
    before: override.before ?? base.before,
    after: override.after ?? base.after,
    firstLine: override.firstLine ?? base.firstLine,
    hanging: override.hanging ?? base.hanging,
    leftInd: override.leftInd ?? base.leftInd,
    numId: override.numId ?? base.numId,
  };
}

function mergeRPr(base: RawRPr, override: RawRPr): RawRPr {
  return {
    font: override.font ?? base.font,
    sz: override.sz ?? base.sz,
    color: override.color ?? base.color,
    bold: override.bold !== null ? override.bold : base.bold,
    italic: override.italic !== null ? override.italic : base.italic,
    underline: override.underline !== null ? override.underline : base.underline,
    highlight: override.highlight ?? base.highlight,
    caps: override.caps !== null ? override.caps : base.caps,
  };
}

function classifyCanonicalStyle(styleId: string | null, styleName: string | null): 'Normal' | 'Heading1' | 'Heading2' | 'Other' {
  const idNorm = normalizeText(styleId ?? '').replace(/\s+/g, '');
  const nameNorm = normalizeText(styleName ?? '').replace(/\s+/g, '');

  if (
    idNorm === 'heading1' ||
    idNorm === 'ttulo1' ||
    idNorm === 'titulo1' ||
    nameNorm === 'heading1' ||
    nameNorm === 'titulo1'
  ) {
    return 'Heading1';
  }
  if (
    idNorm === 'heading2' ||
    idNorm === 'ttulo2' ||
    idNorm === 'titulo2' ||
    nameNorm === 'heading2' ||
    nameNorm === 'titulo2'
  ) {
    return 'Heading2';
  }
  if (idNorm === 'normal' || nameNorm === 'normal' || (!styleId && !styleName)) {
    return 'Normal';
  }
  return 'Other';
}

interface RawStyleDef {
  styleId: string;
  name: string;
  type: string;
  isDefault: boolean;
  basedOn: string | null;
  pPr: RawPPr;
  rPr: RawRPr;
}

/**
 * Opens a .docx file with JSZip + DOMParser and extracts complete effective OOXML properties
 * (resolving direct -> pStyle/basedOn -> Normal -> docDefaults).
 */
export async function parseDocxWithJSZip(file: File): Promise<ParsedWordDocument> {
  if (!file.name.toLowerCase().endsWith('.docx')) {
    throw new Error('Guarda tu archivo como Documento de Word (.docx) con F12 y vuelve a subirlo');
  }

  let zip: JSZip;
  try {
    const buffer = await file.arrayBuffer();
    zip = await JSZip.loadAsync(buffer);
  } catch {
    throw new Error('Guarda tu archivo como Documento de Word (.docx) con F12 y vuelve a subirlo');
  }

  const docXmlFile = zip.file('word/document.xml');
  if (!docXmlFile) {
    throw new Error('Guarda tu archivo como Documento de Word (.docx) con F12 y vuelve a subirlo');
  }

  const parser = new DOMParser();
  const docXmlStr = await docXmlFile.async('string');
  const docXml = parser.parseFromString(docXmlStr, 'application/xml');

  // 1. Parse styles.xml
  const stylesMap = new Map<string, RawStyleDef>();
  let docDefaultPPr = parsePPr(null);
  let docDefaultRPr = parseRPr(null);
  let defaultParaStyleId = 'Normal';

  const stylesFile = zip.file('word/styles.xml');
  if (stylesFile) {
    const stylesStr = await stylesFile.async('string');
    const stylesXml = parser.parseFromString(stylesStr, 'application/xml');

    const docDefaults = stylesXml.getElementsByTagNameNS(W_NS, 'docDefaults')[0] ?? stylesXml.getElementsByTagName('w:docDefaults')[0] ?? null;
    if (docDefaults) {
      const rPrDefault = getDirectChild(docDefaults, 'rPrDefault');
      const pPrDefault = getDirectChild(docDefaults, 'pPrDefault');
      docDefaultRPr = parseRPr(getDirectChild(rPrDefault, 'rPr'));
      docDefaultPPr = parsePPr(getDirectChild(pPrDefault, 'pPr'));
    }

    const styleEls = Array.from(stylesXml.getElementsByTagNameNS(W_NS, 'style'));
    for (const sEl of styleEls) {
      const styleId = getAttr(sEl, 'styleId') ?? '';
      if (!styleId) continue;
      const type = getAttr(sEl, 'type') ?? 'paragraph';
      const isDefault = getAttr(sEl, 'default') === '1' || getAttr(sEl, 'default') === 'true';
      const nameEl = getDirectChild(sEl, 'name');
      const basedOnEl = getDirectChild(sEl, 'basedOn');
      const name = getAttr(nameEl, 'val') ?? styleId;
      const basedOn = getAttr(basedOnEl, 'val');
      const pPr = parsePPr(getDirectChild(sEl, 'pPr'));
      const rPr = parseRPr(getDirectChild(sEl, 'rPr'));

      if (type === 'paragraph' && isDefault) {
        defaultParaStyleId = styleId;
      }

      stylesMap.set(styleId, { styleId, name, type, isDefault, basedOn, pPr, rPr });
    }
  }

  function resolveStyleChain(styleId: string | null): { pPr: RawPPr; rPr: RawRPr; name: string | null } {
    const visited = new Set<string>();
    const chain: RawStyleDef[] = [];
    let currentId = styleId ?? defaultParaStyleId;

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);
      const def = stylesMap.get(currentId);
      if (!def) break;
      chain.unshift(def); // ancestor first
      currentId = def.basedOn ?? '';
    }

    let pPr = { ...docDefaultPPr };
    let rPr = { ...docDefaultRPr };

    // Apply Normal style base if not already in chain
    const normalDef = stylesMap.get(defaultParaStyleId) ?? stylesMap.get('Normal');
    if (normalDef && !chain.some((c) => c.styleId === normalDef.styleId)) {
      pPr = mergePPr(pPr, normalDef.pPr);
      rPr = mergeRPr(rPr, normalDef.rPr);
    }

    for (const def of chain) {
      pPr = mergePPr(pPr, def.pPr);
      rPr = mergeRPr(rPr, def.rPr);
    }

    const leaf = styleId ? stylesMap.get(styleId) : normalDef;
    return { pPr, rPr, name: leaf?.name ?? styleId };
  }

  function findStyleByCanonical(target: 'Normal' | 'Heading1' | 'Heading2'): DocxStyleResolved | null {
    for (const def of stylesMap.values()) {
      if (def.type !== 'paragraph') continue;
      if (classifyCanonicalStyle(def.styleId, def.name) === target) {
        const resolved = resolveStyleChain(def.styleId);
        return {
          styleId: def.styleId,
          name: def.name,
          font: resolved.rPr.font,
          sz: resolved.rPr.sz,
          color: resolved.rPr.color,
          bold: resolved.rPr.bold,
          italic: resolved.rPr.italic,
          jc: resolved.pPr.jc,
          line: resolved.pPr.line,
          before: resolved.pPr.before,
          after: resolved.pPr.after,
          firstLine: resolved.pPr.firstLine,
          hanging: resolved.pPr.hanging,
        };
      }
    }
    return null;
  }

  // 2. Parse numbering.xml (mapping numId -> abstractNumId -> lvl 0 numFmt)
  const numIdToFmt = new Map<string, string>();
  const numberingFile = zip.file('word/numbering.xml');
  if (numberingFile) {
    const numStr = await numberingFile.async('string');
    const numXml = parser.parseFromString(numStr, 'application/xml');
    const abstractToFmt = new Map<string, string>();

    const abstractEls = Array.from(numXml.getElementsByTagNameNS(W_NS, 'abstractNum'));
    for (const absEl of abstractEls) {
      const absId = getAttr(absEl, 'abstractNumId');
      if (!absId) continue;
      const lvls = getDirectChildren(absEl, 'lvl');
      const lvl0 = lvls.find((l) => getAttr(l, 'ilvl') === '0') ?? lvls[0] ?? null;
      const numFmtEl = getDirectChild(lvl0, 'numFmt');
      const fmt = getAttr(numFmtEl, 'val');
      if (fmt) abstractToFmt.set(absId, fmt.toLowerCase());
    }

    const numEls = Array.from(numXml.getElementsByTagNameNS(W_NS, 'num'));
    for (const numEl of numEls) {
      const numId = getAttr(numEl, 'numId');
      const absRef = getDirectChild(numEl, 'abstractNumId');
      const absId = getAttr(absRef, 'val');
      if (numId && absId && abstractToFmt.has(absId)) {
        numIdToFmt.set(numId, abstractToFmt.get(absId)!);
      }
    }
  }

  // 3. Parse section properties (page size & margins)
  const sectPrs = Array.from(docXml.getElementsByTagNameNS(W_NS, 'sectPr'));
  const sectPr = sectPrs[sectPrs.length - 1] ?? null;
  const pgSz = getDirectChild(sectPr, 'pgSz');
  const pgMar = getDirectChild(sectPr, 'pgMar');

  const widthTwips = getNumAttr(pgSz, 'w');
  const heightTwips = getNumAttr(pgSz, 'h');
  const orientRaw = (getAttr(pgSz, 'orient') ?? 'portrait').toLowerCase();
  const orientation: 'portrait' | 'landscape' = orientRaw === 'landscape' ? 'landscape' : 'portrait';

  const page = {
    widthTwips,
    heightTwips,
    widthCm: twipsToCm(widthTwips),
    heightCm: twipsToCm(heightTwips),
    orientation,
    marginTopCm: twipsToCm(getNumAttr(pgMar, 'top')),
    marginBottomCm: twipsToCm(getNumAttr(pgMar, 'bottom')),
    marginLeftCm: twipsToCm(getNumAttr(pgMar, 'left')),
    marginRightCm: twipsToCm(getNumAttr(pgMar, 'right')),
  };

  // Helper to extract a paragraph
  function parseParagraphElement(pEl: Element, index: number, inTable: boolean): DocxParagraphInfo {
    const pPrEl = getDirectChild(pEl, 'pPr');
    const directPPr = parsePPr(pPrEl);
    const pPrRPr = parseRPr(getDirectChild(pPrEl, 'rPr'));

    const styleId = directPPr.styleId;
    const styleResolved = resolveStyleChain(styleId);
    const effPPr = mergePPr(styleResolved.pPr, directPPr);
    const paraBaseRPr = mergeRPr(styleResolved.rPr, pPrRPr);

    const runs: DocxRunInfo[] = [];
    let fullText = '';
    let firstTokenWasTab = false;
    let sawNonEmptyContent = false;
    let hasDirectRunFormatOverride = false;

    // Collect direct w:r children (and runs inside w:hyperlink if any)
    const runEls: Element[] = [];
    for (let i = 0; i < pEl.childNodes.length; i++) {
      const child = pEl.childNodes[i];
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      if (el.localName === 'r') {
        runEls.push(el);
      } else if (el.localName === 'hyperlink' || el.localName === 'ins') {
        runEls.push(...getDirectChildren(el, 'r'));
      }
    }

    for (const rEl of runEls) {
      const rPrEl = getDirectChild(rEl, 'rPr');
      const directRPr = parseRPr(rPrEl);
      const effRPr = mergeRPr(paraBaseRPr, directRPr);

      let runText = '';
      let hasTab = false;

      for (let i = 0; i < rEl.childNodes.length; i++) {
        const node = rEl.childNodes[i];
        if (node.nodeType !== Node.ELEMENT_NODE) continue;
        const el = node as Element;
        if (el.localName === 't') {
          const t = el.textContent ?? '';
          runText += t;
          if (t.trim().length > 0) sawNonEmptyContent = true;
        } else if (el.localName === 'tab') {
          hasTab = true;
          if (!sawNonEmptyContent) firstTokenWasTab = true;
        } else if (el.localName === 'br') {
          runText += '\n';
        }
      }

      const hasDirect =
        directRPr.bold !== null ||
        directRPr.sz !== null ||
        directRPr.color !== null ||
        directRPr.font !== null;
      if (hasDirect && runText.trim().length > 0) {
        hasDirectRunFormatOverride = true;
      }

      if (runText.length > 0 || hasTab) {
        fullText += runText;
        runs.push({
          text: runText,
          font: effRPr.font,
          sz: effRPr.sz,
          color: effRPr.color,
          bold: Boolean(effRPr.bold),
          italic: Boolean(effRPr.italic),
          underline: Boolean(effRPr.underline),
          highlight: effRPr.highlight,
          caps: Boolean(effRPr.caps),
          hasDirectFormatting: hasDirect,
          hasTab,
        });
      }
    }

    const nonEmptyRuns = runs.filter((r) => r.text.trim().length > 0);
    const firstNonEmptyRun = nonEmptyRuns[0] ?? null;

    const trimmedText = fullText.trim();
    const isEmpty = trimmedText.length === 0;
    const startsWithSpaces = !isEmpty && /^[ \u00A0]+/.test(fullText);
    const hasDoubleSpaces = !isEmpty && /[ \u00A0]{2,}/.test(trimmedText);

    const numId = effPPr.numId;
    const numFmt = numId && numId !== '0' ? (numIdToFmt.get(numId) ?? 'unknown') : null;

    return {
      index,
      text: fullText,
      trimmedText,
      isEmpty,
      inTable,
      styleId,
      styleName: styleResolved.name,
      canonicalStyle: classifyCanonicalStyle(styleId, styleResolved.name),
      jc: effPPr.jc ?? 'left',
      line: effPPr.line ?? 240,
      lineRule: effPPr.lineRule ?? 'auto',
      before: effPPr.before ?? 0,
      after: effPPr.after ?? 0,
      firstLine: effPPr.firstLine ?? 0,
      hanging: effPPr.hanging ?? 0,
      leftInd: effPPr.leftInd ?? 0,
      numId: numId && numId !== '0' ? numId : null,
      numFmt,
      startsWithTab: !isEmpty && firstTokenWasTab,
      startsWithSpaces,
      hasDoubleSpaces,
      runs,
      effectiveFont: firstNonEmptyRun?.font ?? paraBaseRPr.font,
      effectiveSz: firstNonEmptyRun?.sz ?? paraBaseRPr.sz,
      effectiveColor: firstNonEmptyRun?.color ?? paraBaseRPr.color,
      allRunsBold: nonEmptyRuns.length > 0 && nonEmptyRuns.every((r) => r.bold),
      allRunsItalic: nonEmptyRuns.length > 0 && nonEmptyRuns.every((r) => r.italic),
      anyRunBold: nonEmptyRuns.some((r) => r.bold),
      anyRunUnderline: nonEmptyRuns.some((r) => r.underline),
      hasDirectRunFormatOverride,
    };
  }

  // 4. Walk w:body children (top-level paragraphs and tables)
  const bodyEl = docXml.getElementsByTagNameNS(W_NS, 'body')[0] ?? docXml.getElementsByTagName('w:body')[0];
  const paragraphs: DocxParagraphInfo[] = [];
  const tables: DocxTableInfo[] = [];
  const plainLines: string[] = [];

  if (bodyEl) {
    let pCounter = 0;
    for (let i = 0; i < bodyEl.childNodes.length; i++) {
      const node = bodyEl.childNodes[i];
      if (node.nodeType !== Node.ELEMENT_NODE) continue;
      const el = node as Element;

      if (el.localName === 'p') {
        const pInfo = parseParagraphElement(el, pCounter++, false);
        paragraphs.push(pInfo);
        if (!pInfo.isEmpty) plainLines.push(pInfo.trimmedText);
      } else if (el.localName === 'tbl') {
        const rows: DocxTableCellInfo[][] = [];
        const trEls = getDirectChildren(el, 'tr');
        for (const tr of trEls) {
          const rowCells: DocxTableCellInfo[] = [];
          const tcEls = getDirectChildren(tr, 'tc');
          for (const tc of tcEls) {
            const tcPr = getDirectChild(tc, 'tcPr');
            const shd = getDirectChild(tcPr, 'shd');
            const fillRaw = getAttr(shd, 'fill');
            const shadingFill = fillRaw ? fillRaw.toUpperCase() : null;

            const cellParas = getDirectChildren(tc, 'p').map((cp, idx) =>
              parseParagraphElement(cp, idx, true)
            );
            const cellText = cellParas.map((cp) => cp.trimmedText).filter(Boolean).join(' ');
            const firstParaWithText = cellParas.find((cp) => !cp.isEmpty) ?? cellParas[0] ?? null;

            rowCells.push({
              text: cellText,
              shadingFill,
              jc: firstParaWithText?.jc ?? 'left',
            });
          }
          rows.push(rowCells);
          plainLines.push(rowCells.map((c) => c.text).join(' | '));
        }
        tables.push({ rows });
      }
    }
  }

  // 5. Cleanliness Audit ("auditoría con ¶")
  const firstNonEmptyIdx = paragraphs.findIndex((p) => !p.isEmpty);
  let lastNonEmptyIdx = -1;
  for (let i = paragraphs.length - 1; i >= 0; i--) {
    if (!paragraphs[i].isEmpty) {
      lastNonEmptyIdx = i;
      break;
    }
  }

  let emptyParagraphsBetweenContent = 0;
  if (firstNonEmptyIdx !== -1 && lastNonEmptyIdx > firstNonEmptyIdx) {
    for (let i = firstNonEmptyIdx + 1; i < lastNonEmptyIdx; i++) {
      if (paragraphs[i].isEmpty) emptyParagraphsBetweenContent++;
    }
  }

  const nonEmptyBodyParas = paragraphs.filter((p) => !p.isEmpty);
  const paragraphsWithDoubleSpaces = nonEmptyBodyParas.filter((p) => p.hasDoubleSpaces).length;
  const paragraphsWithLeadingSpaces = nonEmptyBodyParas.filter((p) => p.startsWithSpaces).length;
  const paragraphsWithLeadingTabs = nonEmptyBodyParas.filter((p) => p.startsWithTab).length;

  return {
    fileName: file.name,
    plainText: plainLines.join('\n'),
    page,
    styles: {
      normal: findStyleByCanonical('Normal'),
      heading1: findStyleByCanonical('Heading1'),
      heading2: findStyleByCanonical('Heading2'),
    },
    paragraphs,
    tables,
    cleanup: {
      emptyParagraphsBetweenContent,
      paragraphsWithDoubleSpaces,
      paragraphsWithLeadingSpaces,
      paragraphsWithLeadingTabs,
    },
  };
}

// --- Tolerance helpers per specification ---
function approxCm(actual: number | null, expectedCm: number, tol = 0.05): boolean {
  if (actual === null) return false;
  return Math.abs(actual - expectedCm) <= tol;
}

function approxTwipsFromCm(actualTwips: number | null, expectedCm: number, tolCm = 0.05): boolean {
  if (actualTwips === null) return false;
  return Math.abs(actualTwips / TWIPS_PER_CM - expectedCm) <= tolCm;
}

function approxSz(actualHalfPt: number | null, expectedHalfPt: number): boolean {
  if (actualHalfPt === null) return false;
  return Math.abs(actualHalfPt - expectedHalfPt) <= 1; // ±0.5 pt = ±1 half-pt
}

function approxTwipsPt(actualTwips: number | null, expectedTwips: number): boolean {
  if (actualTwips === null) return false;
  return Math.abs(actualTwips - expectedTwips) <= 10; // ±0.5 pt = ±10 twips
}

function approxLine(actualLine: number | null, expectedLine: number): boolean {
  if (actualLine === null) return false;
  return Math.abs(actualLine - expectedLine) <= 10;
}

function fontMatches(actual: string | null, accepted: string[]): boolean {
  if (!actual) return false;
  const norm = actual.trim().toLowerCase();
  return accepted.some((f) => norm === f.toLowerCase() || norm.includes(f.toLowerCase()));
}

function colorMatches(actual: string | null, expectedHex: string): boolean {
  if (!actual) return false;
  return actual.replace(/^#/, '').toUpperCase() === expectedHex.replace(/^#/, '').toUpperCase();
}

function isCartaVertical(doc: ParsedWordDocument): { ok: boolean; detail: string } {
  const isCarta = approxCm(doc.page.widthCm, 21.59, 0.08) && approxCm(doc.page.heightCm, 27.94, 0.08);
  const isPortrait = doc.page.orientation === 'portrait';
  const ok = isCarta && isPortrait;
  const isA4 = approxCm(doc.page.widthCm, 21.0, 0.08) && approxCm(doc.page.heightCm, 29.7, 0.08);
  const detail = ok
    ? `Papel Carta (${doc.page.widthCm} × ${doc.page.heightCm} cm), orientación vertical.`
    : `Detectado: ${doc.page.widthCm ?? '?'} × ${doc.page.heightCm ?? '?'} cm${isA4 ? ' (formato A4)' : ''}, orientación ${doc.page.orientation}.`;
  return { ok, detail };
}

function isMarginsNormal(doc: ParsedWordDocument): { ok: boolean; detail: string } {
  const topOk = approxCm(doc.page.marginTopCm, 2.5);
  const bottomOk = approxCm(doc.page.marginBottomCm, 2.5);
  const leftOk = approxCm(doc.page.marginLeftCm, 3.0);
  const rightOk = approxCm(doc.page.marginRightCm, 3.0);
  const ok = topOk && bottomOk && leftOk && rightOk;
  const detail = ok
    ? `Márgenes corporativos correctos (Sup ${doc.page.marginTopCm} / Inf ${doc.page.marginBottomCm} / Izq ${doc.page.marginLeftCm} / Der ${doc.page.marginRightCm} cm).`
    : `Márgenes detectados: Sup ${doc.page.marginTopCm ?? '?'} cm, Inf ${doc.page.marginBottomCm ?? '?'} cm, Izq ${doc.page.marginLeftCm ?? '?'} cm, Der ${doc.page.marginRightCm ?? '?'} cm.`;
  return { ok, detail };
}

/**
 * Deterministic OOXML validator for all Word TACAL levels (W1..W8 and custom generated exercises).
 */
export function validateWordDocxOoxml(
  activity: Activity,
  doc: ParsedWordDocument
): CodeValidationReport {
  const key = activity.wordDocxSpec?.validationKey ?? 'custom';
  const items: CodeValidationItem[] = [];
  const extraNotes: string[] = [];
  const nonEmpty = doc.paragraphs.filter((p) => !p.isEmpty);

  if (key === 'W1') {
    const expectedTexts = [
      'Fundación TACAL impulsa la formación de asistentes administrativos.',
      'La redacción profesional es una competencia clave en la oficina.',
      'Nuestro compromiso es la INCLUSIÓN LABORAL de cada participante.',
      'esta línea debe quedar en mayúsculas sostenidas.',
      'Esta oración debe verse igual que la primera.',
    ];

    const p1 = nonEmpty[0];
    const p2 = nonEmpty[1];
    const p3 = nonEmpty[2];
    const p4 = nonEmpty[3];
    const p5 = nonEmpty[4];

    // Line 1: all non-empty runs bold + 002060
    const l1Runs = (p1?.runs ?? []).filter((r) => r.text.trim().length > 0);
    const l1Ok =
      l1Runs.length > 0 && l1Runs.every((r) => r.bold && colorMatches(r.color, '002060'));
    items.push({
      criterio: 'Línea 1: Negrita y color Azul Marino (#002060)',
      cumple: l1Ok,
      detalle: l1Ok
        ? 'Todos los fragmentos de la línea 1 tienen negrita y color #002060.'
        : `Línea 1 detectada: negrita=${p1?.allRunsBold ? 'sí' : 'no'}, color=${p1?.effectiveColor ?? 'ninguno'}.`,
    });

    // Line 2: italic + Georgia + 12pt (24 half-pt)
    const l2Runs = (p2?.runs ?? []).filter((r) => r.text.trim().length > 0);
    const l2Ok =
      l2Runs.length > 0 &&
      l2Runs.every(
        (r) => r.italic && fontMatches(r.font, ['Georgia']) && approxSz(r.sz, 24)
      );
    items.push({
      criterio: 'Línea 2: Cursiva, fuente Georgia y tamaño 12 pt',
      cumple: l2Ok,
      detalle: l2Ok
        ? 'Línea 2 en cursiva, Georgia 12 pt.'
        : `Línea 2 detectada: cursiva=${p2?.allRunsItalic ? 'sí' : 'no'}, fuente=${p2?.effectiveFont ?? '?'}, tamaño=${p2?.effectiveSz ? p2.effectiveSz / 2 : '?'} pt.`,
    });

    // Line 3: underline + yellow highlight ONLY on "INCLUSIÓN LABORAL", rest NOT highlighted
    const l3Runs = (p3?.runs ?? []).filter((r) => r.text.trim().length > 0);
    let highlightedText = '';
    let unhighlightedNonTarget = true;
    let targetUnderlined = true;
    for (const r of l3Runs) {
      const rNorm = normalizeText(r.text);
      const isTargetChunk =
        rNorm.includes('inclusion') || rNorm.includes('laboral');
      if (r.highlight === 'yellow') {
        highlightedText += ' ' + rNorm;
        if (!isTargetChunk && rNorm.replace(/[^a-z]/g, '').length > 0) {
          unhighlightedNonTarget = false;
        }
      }
      if (isTargetChunk && (!r.underline || r.highlight !== 'yellow')) {
        targetUnderlined = false;
      }
    }
    const hasTargetHighlighted =
      highlightedText.includes('inclusion') && highlightedText.includes('laboral');
    const l3Ok = hasTargetHighlighted && unhighlightedNonTarget && targetUnderlined;
    items.push({
      criterio: 'Línea 3: Subrayado y resaltado amarillo solo en "INCLUSIÓN LABORAL"',
      cumple: l3Ok,
      detalle: l3Ok
        ? 'Solo las palabras "INCLUSIÓN LABORAL" están subrayadas y resaltadas en amarillo.'
        : !unhighlightedNonTarget
          ? 'Se detectó resaltado amarillo en el resto de la línea además de las palabras pedidas.'
          : 'Revisa que "INCLUSIÓN LABORAL" tenga subrayado y resaltado amarillo, y el resto de la línea quede sin resaltado.',
    });

    // Line 4: all uppercase text or w:caps
    const l4Text = p4?.trimmedText ?? '';
    const l4Letters = l4Text.replace(/[^a-zA-ZáéíóúÁÉÍÓÚñÑ]/g, '');
    const l4AllCapsText = l4Letters.length > 5 && l4Text === l4Text.toUpperCase();
    const l4AllCapsFormat =
      (p4?.runs ?? []).filter((r) => r.text.trim().length > 0).length > 0 &&
      (p4?.runs ?? []).filter((r) => r.text.trim().length > 0).every((r) => r.caps);
    const l4Ok = l4AllCapsText || l4AllCapsFormat;
    items.push({
      criterio: 'Línea 4: Convertida a MAYÚSCULAS sostenidas',
      cumple: l4Ok,
      detalle: l4Ok
        ? 'La línea 4 está completamente en mayúsculas.'
        : 'La línea 4 aún contiene minúsculas (no se convirtió a mayúsculas sostenidas).',
    });

    // Line 5: same format as Line 1 (bold + 002060)
    const l5Runs = (p5?.runs ?? []).filter((r) => r.text.trim().length > 0);
    const l5Ok =
      l5Runs.length > 0 && l5Runs.every((r) => r.bold && colorMatches(r.color, '002060'));
    items.push({
      criterio: 'Línea 5: Formato copiado desde la línea 1 (negrita y color #002060)',
      cumple: l5Ok,
      detalle: l5Ok
        ? 'Línea 5 coincide con el formato de la línea 1.'
        : `Línea 5 detectada: negrita=${p5?.allRunsBold ? 'sí' : 'no'}, color=${p5?.effectiveColor ?? 'ninguno'}.`,
    });

    // Text integrity (ignoring leading numbers like "1. " and case)
    const cleanStrip = (s: string) =>
      normalizeText(s)
        .replace(/^\d+[\.\)\-\s]+/, '')
        .replace(/[^a-z0-9\s]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    const textMatchCount = expectedTexts.filter((exp, i) => {
      const actual = nonEmpty[i]?.trimmedText ?? '';
      return cleanStrip(actual) === cleanStrip(exp);
    }).length;
    const textOk = textMatchCount === expectedTexts.length;
    items.push({
      criterio: 'Texto original de la plantilla conservado sin alteraciones',
      cumple: textOk,
      detalle: textOk
        ? 'Las 5 oraciones conservan exactamente el texto original de la plantilla.'
        : `Coinciden ${textMatchCount}/5 oraciones con el texto base de la plantilla.`,
    });
  } else if (key === 'W2') {
    const pageCheck = isCartaVertical(doc);
    items.push({
      criterio: 'Tamaño de papel Carta (21,59 × 27,94 cm) y orientación vertical',
      cumple: pageCheck.ok,
      detalle: pageCheck.detail,
    });

    const marginCheck = isMarginsNormal(doc);
    items.push({
      criterio: 'Márgenes corporativos Normal (Sup/Inf 2,5 cm · Izq/Der 3,0 cm)',
      cumple: marginCheck.ok,
      detalle: marginCheck.detail,
    });

    const hasTitle = nonEmpty.some((p) => normalizeText(p.trimmedText).includes('configuracion de pagina'));
    const bodyChars = nonEmpty
      .filter((p) => !normalizeText(p.trimmedText).includes('configuracion de pagina'))
      .reduce((acc, p) => acc + p.trimmedText.length, 0);
    const hasContent = nonEmpty.length >= 2 && bodyChars >= 140;
    items.push({
      criterio: 'Título "Configuración de página" y párrafo explicativo (mínimo 3 líneas)',
      cumple: hasTitle && hasContent,
      detalle:
        hasTitle && hasContent
          ? `Título encontrado y explicación con ${bodyChars} caracteres (la IA evaluará la precisión conceptual).`
          : `Título encontrado: ${hasTitle ? 'sí' : 'no'}; texto explicativo: ${bodyChars} caracteres.`,
    });
    extraNotes.push(
      'Evaluar por IA si el párrafo explica correctamente para qué sirven los márgenes (facilitar lectura, encuadernación/archivado, evitar cortes al imprimir).'
    );
  } else if (key === 'W3') {
    const titlePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('comunicado')) ?? nonEmpty[0];
    const datePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('santiago')) ?? nonEmpty[1];
    const bodyPara = nonEmpty.find((p) => p.trimmedText.length > 100) ?? nonEmpty[2];
    const reqParas = nonEmpty.filter((p) => normalizeText(p.trimmedText).includes('requisito'));

    const titleOk = titlePara?.jc === 'center';
    items.push({
      criterio: 'Título del comunicado centrado',
      cumple: titleOk,
      detalle: titleOk
        ? 'El título está centrado correctamente.'
        : `Alineación detectada en el título: ${titlePara?.jc ?? 'no encontrado'}.`,
    });

    const dateOk = datePara?.jc === 'right' && !datePara?.startsWithSpaces;
    items.push({
      criterio: 'Fecha alineada a la derecha (sin espacios manuales)',
      cumple: dateOk,
      detalle: dateOk
        ? 'Fecha alineada a la derecha correctamente.'
        : `Alineación detectada en fecha: ${datePara?.jc ?? 'no encontrada'}${datePara?.startsWithSpaces ? ' (contiene espacios iniciales)' : ''}.`,
    });

    const bodyOk = Boolean(bodyPara && bodyPara.jc === 'both' && approxLine(bodyPara.line, 360));
    items.push({
      criterio: 'Párrafo principal justificado con interlineado 1,5',
      cumple: bodyOk,
      detalle: bodyOk
        ? 'Párrafo justificado y con interlineado 1,5.'
        : `Detectado en párrafo: alineación=${bodyPara?.jc ?? '?'}, interlineado=${bodyPara?.line ? (bodyPara.line / 240).toFixed(2) : '?'}.`,
    });

    const listOk =
      reqParas.length >= 3 &&
      reqParas.every((p) => p.numId !== null && (p.numFmt === 'decimal' || p.numFmt === 'unknown'));
    const usedBullet = reqParas.some((p) => p.numFmt === 'bullet');
    items.push({
      criterio: 'Los tres requisitos convertidos en lista numerada',
      cumple: listOk,
      detalle: listOk
        ? `Los ${reqParas.length} requisitos tienen numeración automática (decimal).`
        : usedBullet
          ? 'Se aplicaron viñetas en lugar de lista numerada.'
          : `Solo ${reqParas.filter((p) => p.numId !== null).length}/3 requisitos usan el comando de lista numerada.`,
    });

    const cleanSpaces = doc.cleanup.paragraphsWithLeadingSpaces === 0 && doc.cleanup.paragraphsWithDoubleSpaces === 0;
    items.push({
      criterio: 'Limpieza: sin espacios usados para alinear',
      cumple: cleanSpaces,
      detalle: cleanSpaces
        ? 'No se detectaron espacios fantasma ni alineación con barra espaciadora.'
        : `Se detectaron ${doc.cleanup.paragraphsWithLeadingSpaces} párrafo(s) con espacios iniciales y ${doc.cleanup.paragraphsWithDoubleSpaces} con espacios dobles.`,
    });
  } else if (key === 'W4') {
    const datePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('santiago'));
    const titlePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('comunicado')) ?? nonEmpty[1];
    const longBodyParas = nonEmpty.filter(
      (p) =>
        p !== datePara &&
        p !== titlePara &&
        !normalizeText(p.trimmedText).startsWith('margenes') &&
        !normalizeText(p.trimmedText).startsWith('sangria') &&
        p.trimmedText.length >= 250
    );
    const margenesDef = nonEmpty.find((p) => normalizeText(p.trimmedText).startsWith('margenes:'));
    const sangriaDef = nonEmpty.find((p) => normalizeText(p.trimmedText).startsWith('sangria:'));

    const dateOk = Boolean(datePara && datePara.jc === 'right');
    items.push({
      criterio: 'Fecha con "Santiago" alineada a la derecha',
      cumple: dateOk,
      detalle: dateOk
        ? 'Fecha con "Santiago" alineada a la derecha.'
        : datePara
          ? `Alineación detectada en la fecha: ${datePara.jc}.`
          : 'No se encontró la línea de fecha con "Santiago".',
    });

    const titleOk = Boolean(titlePara && titlePara.jc === 'center' && titlePara.anyRunBold);
    items.push({
      criterio: 'Título centrado y en negrita',
      cumple: titleOk,
      detalle: titleOk
        ? 'Título centrado y en negrita.'
        : `Detectado en título: alineación=${titlePara?.jc ?? '?'}, negrita=${titlePara?.anyRunBold ? 'sí' : 'no'}.`,
    });

    const validBodyParas = longBodyParas.filter(
      (p) =>
        p.jc === 'both' &&
        approxLine(p.line, 360) &&
        approxTwipsPt(p.after, 200) &&
        approxTwipsFromCm(p.firstLine, 1.25)
    );
    const bodyOk = validBodyParas.length >= 2;
    items.push({
      criterio: 'Dos párrafos informativos (>250 caracteres) justificados, interlineado 1,5, espaciado posterior 10 pt y sangría primera línea 1,25 cm',
      cumple: bodyOk,
      detalle: bodyOk
        ? `${validBodyParas.length} párrafos cumplen todas las especificaciones de párrafo.`
        : `Párrafos largos (>250 chars): ${longBodyParas.length}; que cumplen todos los parámetros: ${validBodyParas.length}. Revisa justificado, interlineado, espaciado posterior y sangría de primera línea.`,
    });

    const defsOk = Boolean(
      margenesDef &&
        sangriaDef &&
        approxTwipsFromCm(margenesDef.hanging, 1.5) &&
        approxTwipsFromCm(sangriaDef.hanging, 1.5)
    );
    items.push({
      criterio: 'Definiciones "Márgenes:" y "Sangría:" con sangría francesa de 1,5 cm',
      cumple: defsOk,
      detalle: defsOk
        ? 'Ambas definiciones comienzan correctamente y aplican sangría francesa de 1,5 cm.'
        : `Márgenes: encontrada=${Boolean(margenesDef)} (francesa=${twipsToCm(margenesDef?.hanging ?? 0)} cm); Sangría: encontrada=${Boolean(sangriaDef)} (francesa=${twipsToCm(sangriaDef?.hanging ?? 0)} cm).`,
    });

    const cleanOk =
      doc.cleanup.emptyParagraphsBetweenContent === 0 &&
      doc.cleanup.paragraphsWithDoubleSpaces === 0 &&
      doc.cleanup.paragraphsWithLeadingSpaces === 0 &&
      doc.cleanup.paragraphsWithLeadingTabs === 0;
    items.push({
      criterio: 'Auditoría con ¶: cero párrafos vacíos entre párrafos y cero espacios fantasma',
      cumple: cleanOk,
      detalle: cleanOk
        ? 'Documento limpio sin doble Enter ni espacios/tabulaciones sobrantes.'
        : `Detectados: ${doc.cleanup.emptyParagraphsBetweenContent} Enter vacío(s) entre párrafos, ${doc.cleanup.paragraphsWithDoubleSpaces} espacio(s) doble(s), ${doc.cleanup.paragraphsWithLeadingSpaces} con espacios al inicio, ${doc.cleanup.paragraphsWithLeadingTabs} con tabulación inicial.`,
    });
    extraNotes.push('Evaluar por IA que las definiciones de Márgenes y Sangría sean precisas y que los párrafos tengan buena redacción.');
  } else if (key === 'W5') {
    const stNorm = doc.styles.normal;
    const stH1 = doc.styles.heading1;
    const stH2 = doc.styles.heading2;

    const normalOk = Boolean(
      stNorm &&
        fontMatches(stNorm.font, ['Arial']) &&
        approxSz(stNorm.sz, 22) &&
        stNorm.jc === 'both' &&
        approxLine(stNorm.line, 276) &&
        approxTwipsPt(stNorm.after, 160)
    );
    items.push({
      criterio: 'Estilo Normal modificado en styles.xml (Arial 11 pt, justificado, interlineado 1,15, posterior 8 pt)',
      cumple: normalOk,
      detalle: normalOk
        ? 'Estilo Normal correctamente configurado en styles.xml.'
        : `Normal en styles.xml: fuente=${stNorm?.font ?? '?'}, sz=${stNorm?.sz ? stNorm.sz / 2 : '?'}pt, jc=${stNorm?.jc ?? '?'}, line=${stNorm?.line ?? '?'}, after=${stNorm?.after ? stNorm.after / 20 : '?'}pt.`,
    });

    const h1StyleOk = Boolean(
      stH1 &&
        fontMatches(stH1.font, ['Montserrat', 'Arial']) &&
        approxSz(stH1.sz, 32) &&
        stH1.bold === true &&
        colorMatches(stH1.color, '002060') &&
        approxTwipsPt(stH1.before, 240) &&
        approxTwipsPt(stH1.after, 120)
    );
    items.push({
      criterio: 'Estilo Título 1 modificado en styles.xml (Montserrat/Arial 16 pt, negrita, #002060, ant 12 pt / post 6 pt)',
      cumple: h1StyleOk,
      detalle: h1StyleOk
        ? 'Estilo Título 1 correctamente configurado en styles.xml.'
        : `Título 1 en styles.xml: fuente=${stH1?.font ?? '?'}, sz=${stH1?.sz ? stH1.sz / 2 : '?'}pt, negrita=${stH1?.bold ? 'sí' : 'no'}, color=${stH1?.color ?? '?'}, ant=${stH1?.before ? stH1.before / 20 : '?'}pt, post=${stH1?.after ? stH1.after / 20 : '?'}pt.`,
    });

    const h2StyleOk = Boolean(
      stH2 &&
        fontMatches(stH2.font, ['Arial']) &&
        approxSz(stH2.sz, 26) &&
        stH2.bold === true &&
        colorMatches(stH2.color, 'E36C0A') &&
        approxTwipsPt(stH2.before, 160) &&
        approxTwipsPt(stH2.after, 80)
    );
    items.push({
      criterio: 'Estilo Título 2 modificado en styles.xml (Arial 13 pt, negrita, #E36C0A, ant 8 pt / post 4 pt)',
      cumple: h2StyleOk,
      detalle: h2StyleOk
        ? 'Estilo Título 2 correctamente configurado en styles.xml.'
        : `Título 2 en styles.xml: fuente=${stH2?.font ?? '?'}, sz=${stH2?.sz ? stH2.sz / 2 : '?'}pt, negrita=${stH2?.bold ? 'sí' : 'no'}, color=${stH2?.color ?? '?'}, ant=${stH2?.before ? stH2.before / 20 : '?'}pt, post=${stH2?.after ? stH2.after / 20 : '?'}pt.`,
    });

    const h1Paras = nonEmpty.filter((p) => p.canonicalStyle === 'Heading1');
    const h2Paras = nonEmpty.filter((p) => p.canonicalStyle === 'Heading2');
    const normParas = nonEmpty.filter((p) => p.canonicalStyle === 'Normal');
    const hierarchyOk = h1Paras.length >= 2 && h2Paras.length >= 2 && normParas.length >= 4;

    items.push({
      criterio: 'Estructura jerárquica aplicada (mínimo 2 Título 1, 2 Título 2 y 4 párrafos Normal)',
      cumple: hierarchyOk,
      detalle: hierarchyOk
        ? `Jerarquía correcta: ${h1Paras.length} Título 1, ${h2Paras.length} Título 2 y ${normParas.length} Normal.`
        : `Detectados: ${h1Paras.length} Título 1, ${h2Paras.length} Título 2 y ${normParas.length} párrafos Normal.`,
    });

    // Detect isolated manual formatting on headings instead of modifying styles.xml
    const manualHeadingDetected =
      (!h1StyleOk || !h2StyleOk) &&
      nonEmpty.some(
        (p) =>
          p.hasDirectRunFormatOverride &&
          (colorMatches(p.effectiveColor, '002060') ||
            colorMatches(p.effectiveColor, 'E36C0A') ||
            approxSz(p.effectiveSz, 32) ||
            approxSz(p.effectiveSz, 26))
      );
    items.push({
      criterio: 'Sin formato manual aislado en títulos (formato aplicado vía Estilos)',
      cumple: !manualHeadingDetected,
      detalle: !manualHeadingDetected
        ? 'No se detectó formato manual aislado reemplazando la modificación de estilos.'
        : 'Se detectaron títulos formateados manualmente en el texto, pero el estilo en styles.xml no fue modificado.',
    });
  } else if (key === 'W6') {
    const p = nonEmpty[0];
    const baseText =
      'LA FUNDACIÓN INFORMA QUE A PARTIR DEL PRÓXIMO LUNES TODOS LOS INFORMES DEBERÁN ENTREGARSE EN FORMATO DIGITAL A LA COORDINACIÓN ADMINISTRATIVA, RESPETANDO LOS ESTÁNDARES DE PRESENTACIÓN DEFINIDOS POR LA INSTITUCIÓN PARA TODAS LAS ÁREAS.';

    const allRuns = (p?.runs ?? []).filter((r) => r.text.trim().length > 0);
    const formatCleared =
      Boolean(p) &&
      allRuns.length > 0 &&
      allRuns.every(
        (r) =>
          !fontMatches(r.font, ['Comic Sans']) &&
          !colorMatches(r.color, 'FF0000') &&
          !r.underline &&
          !approxSz(r.sz, 30)
      );
    items.push({
      criterio: 'Formato defectuoso borrado (sin Comic Sans, sin rojo #FF0000, sin subrayado ni 15 pt)',
      cumple: formatCleared,
      detalle: formatCleared
        ? 'Se eliminó todo el formato erróneo del párrafo.'
        : `Detectado: fuente=${p?.effectiveFont ?? '?'}, color=${p?.effectiveColor ?? '?'}, subrayado=${p?.anyRunUnderline ? 'sí' : 'no'}, tamaño=${p?.effectiveSz ? p.effectiveSz / 2 : '?'} pt.`,
    });

    const txt = p?.trimmedText ?? '';
    const letters = txt.match(/[a-zA-ZáéíóúÁÉÍÓÚñÑ]/g) ?? [];
    const upperLetters = txt.match(/[A-ZÁÉÍÓÚÑ]/g) ?? [];
    const upperRatio = letters.length > 0 ? upperLetters.length / letters.length : 1;
    const anyCapsFormat = allRuns.some((r) => r.caps);
    const caseOk = letters.length > 20 && upperRatio < 0.15 && !anyCapsFormat;
    items.push({
      criterio: 'Texto convertido a Tipo oración (<15% mayúsculas y sin formato Todo en mayúsculas)',
      cumple: caseOk,
      detalle: caseOk
        ? `Proporción de mayúsculas correcta (${Math.round(upperRatio * 100)}%).`
        : `Detectado ${Math.round(upperRatio * 100)}% de mayúsculas${anyCapsFormat ? ' y formato w:caps activo' : ''}.`,
    });

    const cleanSpaces =
      Boolean(p) &&
      !p.startsWithSpaces &&
      !p.hasDoubleSpaces &&
      !p.startsWithTab;
    items.push({
      criterio: 'Sin espacios iniciales sobrantes ni espacios dobles',
      cumple: cleanSpaces,
      detalle: cleanSpaces
        ? 'No se detectaron espacios iniciales ni espacios dobles.'
        : 'Todavía quedan espacios al inicio del párrafo o espacios dobles internos.',
    });

    const styleNormalOk = p?.canonicalStyle === 'Normal';
    items.push({
      criterio: 'Estilo Normal aplicado al párrafo',
      cumple: styleNormalOk,
      detalle: styleNormalOk
        ? 'El párrafo utiliza el estilo Normal.'
        : `Estilo detectado: ${p?.styleName ?? p?.styleId ?? 'desconocido'}.`,
    });

    const contentMatches =
      normalizeText(txt).replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim() ===
      normalizeText(baseText).replace(/[^a-z0-9\s]/g, '').replace(/\s+/g, ' ').trim();
    items.push({
      criterio: 'Contenido original preservado sin borrar palabras',
      cumple: contentMatches,
      detalle: contentMatches
        ? 'El texto conserva exactamente el contenido original.'
        : 'El texto difiere del contenido original de la plantilla.',
    });
    extraNotes.push('Evaluar por IA que la primera letra esté en mayúscula y que el nombre propio "Fundación" esté correctamente capitalizado.');
  } else if (key === 'W7') {
    const fullPlainUpper = doc.plainText.toUpperCase();
    const errCount = (fullPlainUpper.match(/ERR[ÓO]NEO/g) ?? []).length;
    const corrCount = (fullPlainUpper.match(/CORRECTO/g) ?? []).length;
    const replaceOk = errCount === 0 && corrCount === 3;
    items.push({
      criterio: 'Buscar y reemplazar: 0 apariciones de "ERRÓNEO" y 3 de "CORRECTO"',
      cumple: replaceOk,
      detalle: replaceOk
        ? 'Todas las apariciones de "ERRÓNEO" fueron reemplazadas por "CORRECTO" (3/3).'
        : `Detectadas ${errCount} aparición(es) de "ERRÓNEO" y ${corrCount} de "CORRECTO".`,
    });

    const tbl = doc.tables[0];
    const has4Rows = Boolean(tbl && tbl.rows.length >= 4);
    const row4 = tbl?.rows[3] ?? [];
    const row4TextNorm = normalizeText(row4.map((c) => c.text).join(' '));
    const row4Filled =
      row4.length >= 4 &&
      row4.every((c) => c.text.trim().length > 0) &&
      !row4TextNorm.includes('maria jose') &&
      !row4TextNorm.includes('carlos soto');
    items.push({
      criterio: 'Tabla con 4 filas y fila 4 completada con datos propios',
      cumple: has4Rows && row4Filled,
      detalle:
        has4Rows && row4Filled
          ? `La tabla tiene ${tbl.rows.length} filas y la nueva fila 4 está completa con tus datos.`
          : !tbl
            ? 'No se encontró la tabla del ejercicio.'
            : `Filas detectadas: ${tbl.rows.length}. Verifica haber agregado la fila 4 con las 4 columnas completas sin repetir datos anteriores.`,
    });

    const headerRow = tbl?.rows[0] ?? [];
    const headerShaded =
      headerRow.length >= 4 &&
      headerRow.every(
        (c) =>
          c.shadingFill !== null &&
          c.shadingFill !== 'AUTO' &&
          c.shadingFill !== 'FFFFFF' &&
          c.shadingFill !== 'CLEAR'
      );
    items.push({
      criterio: 'Fila de encabezado de la tabla con color de sombreado',
      cumple: headerShaded,
      detalle: headerShaded
        ? 'Todas las celdas del encabezado tienen sombreado aplicado.'
        : 'Una o más celdas del encabezado siguen sin color de sombreado (blanco/automático).',
    });

    const estadoCentered =
      Boolean(tbl && tbl.rows.length >= 3) &&
      tbl.rows.every((r) => r[3]?.jc === 'center');
    items.push({
      criterio: 'Columna "Estado" centrada en todas las filas de la tabla',
      cumple: estadoCentered,
      detalle: estadoCentered
        ? 'Todas las celdas de la columna Estado están centradas.'
        : 'Una o más celdas de la columna Estado no están centradas.',
    });
  } else if (key === 'W8') {
    // Integradora — 8 exact code criteria + 2 AI criteria
    const pageCheck = isCartaVertical(doc);
    const marginCheck = isMarginsNormal(doc);
    items.push({
      criterio: '1. Página Carta, vertical y márgenes corporativos (2,5 / 2,5 / 3,0 / 3,0 cm)',
      cumple: pageCheck.ok && marginCheck.ok,
      detalle: `${pageCheck.detail} ${marginCheck.detail}`,
    });

    const datePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('santiago'));
    const dateOk = Boolean(datePara && datePara.jc === 'right' && (datePara.firstLine ?? 0) <= 30);
    items.push({
      criterio: '2. Fecha alineada a la derecha y sin sangría de primera línea',
      cumple: dateOk,
      detalle: dateOk
        ? 'Fecha alineada a la derecha y sin sangría.'
        : `Detectado en fecha: alineación=${datePara?.jc ?? 'no encontrada'}, sangría 1ª línea=${twipsToCm(datePara?.firstLine ?? 0)} cm.`,
    });

    const titlePara = nonEmpty.find((p) => normalizeText(p.trimmedText).includes('memorandum'));
    const titleOk = Boolean(
      titlePara &&
        titlePara.jc === 'center' &&
        titlePara.anyRunBold &&
        approxSz(titlePara.effectiveSz, 28) &&
        (titlePara.firstLine ?? 0) <= 30
    );
    items.push({
      criterio: '3. Título del memorándum centrado, negrita, 14 pt y sin sangría',
      cumple: titleOk,
      detalle: titleOk
        ? 'Título del memorándum cumple tamaño 14 pt, centrado, negrita y sin sangría.'
        : `Detectado en título: jc=${titlePara?.jc ?? '?'}, negrita=${titlePara?.anyRunBold ? 'sí' : 'no'}, sz=${titlePara?.effectiveSz ? titlePara.effectiveSz / 2 : '?'}pt, sangría=${twipsToCm(titlePara?.firstLine ?? 0)} cm.`,
    });

    const h1Paras = nonEmpty.filter((p) => p.canonicalStyle === 'Heading1');
    const stH1 = doc.styles.heading1;
    const h1Ok = Boolean(
      h1Paras.length >= 2 &&
        stH1 &&
        fontMatches(stH1.font, ['Montserrat', 'Arial']) &&
        approxSz(stH1.sz, 28) &&
        stH1.bold === true &&
        colorMatches(stH1.color, '002060')
    );
    items.push({
      criterio: '4. Dos párrafos con estilo Título 1 y estilo Título 1 (14 pt, negrita, #002060) en styles.xml',
      cumple: h1Ok,
      detalle: h1Ok
        ? `Detectados ${h1Paras.length} párrafos Título 1 y estilo configurado en styles.xml.`
        : `Párrafos con Título 1: ${h1Paras.length}/2. Estilo en styles.xml: fuente=${stH1?.font ?? '?'}, sz=${stH1?.sz ? stH1.sz / 2 : '?'}pt, negrita=${stH1?.bold ? 'sí' : 'no'}, color=${stH1?.color ?? '?'}.`,
    });

    const h2Paras = nonEmpty.filter((p) => p.canonicalStyle === 'Heading2');
    const stH2 = doc.styles.heading2;
    const h2Ok = Boolean(
      h2Paras.length >= 1 &&
        stH2 &&
        fontMatches(stH2.font, ['Arial']) &&
        approxSz(stH2.sz, 24) &&
        stH2.bold === true &&
        colorMatches(stH2.color, 'E36C0A')
    );
    items.push({
      criterio: '5. Un párrafo con estilo Título 2 y estilo Título 2 (12 pt, negrita, #E36C0A) en styles.xml',
      cumple: h2Ok,
      detalle: h2Ok
        ? `Detectado(s) ${h2Paras.length} párrafo(s) Título 2 y estilo configurado en styles.xml.`
        : `Párrafos con Título 2: ${h2Paras.length}/1. Estilo en styles.xml: fuente=${stH2?.font ?? '?'}, sz=${stH2?.sz ? stH2.sz / 2 : '?'}pt, negrita=${stH2?.bold ? 'sí' : 'no'}, color=${stH2?.color ?? '?'}.`,
    });

    const bodyCandidates = nonEmpty.filter(
      (p) =>
        p !== datePara &&
        p !== titlePara &&
        p.canonicalStyle === 'Normal' &&
        !normalizeText(p.trimmedText).startsWith('atentamente') &&
        p.trimmedText.length >= 120
    );
    const validBodies = bodyCandidates.filter(
      (p) =>
        fontMatches(p.effectiveFont, ['Arial']) &&
        approxSz(p.effectiveSz, 22) &&
        p.jc === 'both' &&
        approxLine(p.line, 360) &&
        approxTwipsPt(p.after, 160) &&
        approxTwipsFromCm(p.firstLine, 1.25)
    );
    const bodiesOk = validBodies.length >= 3;
    items.push({
      criterio: '6. Tres párrafos de desarrollo en Arial 11 pt, justificado, interlineado 1,5, posterior 8 pt y sangría 1,25 cm',
      cumple: bodiesOk,
      detalle: bodiesOk
        ? 'Los 3 párrafos de cuerpo cumplen todas las especificaciones corporativas.'
        : `Párrafos de desarrollo encontrados: ${bodyCandidates.length}; que cumplen todos los parámetros: ${validBodies.length}/3.`,
    });

    const closingPara =
      nonEmpty.find((p) => normalizeText(p.trimmedText).includes('atentamente')) ?? nonEmpty[nonEmpty.length - 1];
    const closingOk = Boolean(
      closingPara &&
        closingPara.jc === 'center' &&
        closingPara.anyRunBold &&
        (closingPara.firstLine ?? 0) <= 30
    );
    items.push({
      criterio: '7. Cierre ("Atentamente...") centrado, negrita y sin sangría',
      cumple: closingOk,
      detalle: closingOk
        ? 'Cierre centrado, en negrita y sin sangría.'
        : `Detectado en cierre: jc=${closingPara?.jc ?? '?'}, negrita=${closingPara?.anyRunBold ? 'sí' : 'no'}, sangría=${twipsToCm(closingPara?.firstLine ?? 0)} cm.`,
    });

    const cleanOk =
      doc.cleanup.emptyParagraphsBetweenContent === 0 &&
      doc.cleanup.paragraphsWithDoubleSpaces === 0 &&
      doc.cleanup.paragraphsWithLeadingSpaces === 0 &&
      doc.cleanup.paragraphsWithLeadingTabs === 0;
    items.push({
      criterio: '8. Auditoría con ¶: cero párrafos vacíos entre contenidos y cero espacios dobles',
      cumple: cleanOk,
      detalle: cleanOk
        ? 'Documento impecable sin doble Enter ni espacios o tabulaciones fantasma.'
        : `Detectados: ${doc.cleanup.emptyParagraphsBetweenContent} Enter vacío(s), ${doc.cleanup.paragraphsWithDoubleSpaces} espacio(s) doble(s), ${doc.cleanup.paragraphsWithLeadingSpaces} con espacios al inicio, ${doc.cleanup.paragraphsWithLeadingTabs} con tabulación inicial.`,
    });

    extraNotes.push(
      'CRITERIO IA 9: Revisar mayúsculas al inicio de cada oración y en nombres propios ("Santiago", "Fundación TACAL", "Coordinación de Asistencia Administrativa").',
      'CRITERIO IA 10: Revisar transcripción fiel y sin faltas de ortografía comparando contra el texto base (ignorar diferencias menores de puntuación).'
    );
  } else {
    // Custom AI-generated Word practice activity using TACAL Corporate Standard
    const pageCheck = isCartaVertical(doc);
    const marginCheck = isMarginsNormal(doc);
    items.push({
      criterio: 'Configuración corporativa: papel Carta, vertical y márgenes Normal (2,5 / 3,0 cm)',
      cumple: pageCheck.ok && marginCheck.ok,
      detalle: `${pageCheck.detail} ${marginCheck.detail}`,
    });

    const cleanOk =
      doc.cleanup.emptyParagraphsBetweenContent === 0 &&
      doc.cleanup.paragraphsWithDoubleSpaces === 0 &&
      doc.cleanup.paragraphsWithLeadingSpaces === 0;
    items.push({
      criterio: 'Auditoría con ¶: sin doble Enter entre párrafos ni espacios fantasma',
      cumple: cleanOk,
      detalle: cleanOk
        ? 'Documento limpio sin doble Enter ni espacios sobrantes.'
        : `Detectados: ${doc.cleanup.emptyParagraphsBetweenContent} párrafo(s) vacío(s), ${doc.cleanup.paragraphsWithDoubleSpaces} con espacios dobles, ${doc.cleanup.paragraphsWithLeadingSpaces} con espacios al inicio.`,
    });

    const hasEnoughContent = nonEmpty.length >= 2 && doc.plainText.trim().length >= 120;
    items.push({
      criterio: 'Contenido completo y formato aplicado según las instrucciones del ejercicio',
      cumple: hasEnoughContent,
      detalle: hasEnoughContent
        ? `Se detectaron ${nonEmpty.length} párrafos y ${doc.tables.length} tabla(s) para revisión del tutor.`
        : 'El documento parece muy breve o vacío.',
    });
  }

  const allObjectivePass = items.every((i) => i.cumple);
  const passedCount = items.filter((i) => i.cumple).length;
  const objectiveScore = allObjectivePass
    ? 100
    : Math.min(95, Math.round((passedCount / Math.max(1, items.length)) * 100));

  return {
    items,
    objectiveScore,
    allObjectivePass,
    extraNotes,
  };
}

/**
 * Generates and downloads a real starter .docx template in the browser using the `docx` npm package.
 */
export async function downloadWordTemplate(activity: Activity): Promise<void> {
  const templateId = activity.wordDocxSpec?.templateId;
  if (!templateId) return;

  const pageProperties = {
    page: {
      size: { width: 12240, height: 15840 }, // Carta: 21.59 x 27.94 cm
      margin: { top: 1418, bottom: 1418, left: 1701, right: 1701 }, // 2.5 / 3.0 cm
    },
  };

  let doc: Document;
  let fileName = activity.wordDocxSpec?.templateFileName || `Plantilla_${activity.id}.docx`;

  if (templateId === 'W1') {
    const lines = [
      'Fundación TACAL impulsa la formación de asistentes administrativos.',
      'La redacción profesional es una competencia clave en la oficina.',
      'Nuestro compromiso es la INCLUSIÓN LABORAL de cada participante.',
      'esta línea debe quedar en mayúsculas sostenidas.',
      'Esta oración debe verse igual que la primera.',
    ];
    doc = new Document({
      sections: [
        {
          properties: pageProperties,
          children: lines.map(
            (text) =>
              new Paragraph({
                spacing: { after: 120, line: 240 },
                children: [new TextRun({ text, font: 'Arial', size: 22 })],
              })
          ),
        },
      ],
    });
    fileName = 'Plantilla_W1_Formato_Fuente.docx';
  } else if (templateId === 'W3') {
    const lines = [
      'COMUNICADO INTERNO DE CAPACITACIÓN — FUNDACIÓN TACAL',
      'Santiago de Chile, noviembre de 2026',
      'Estimados participantes, el presente documento tiene como propósito certificar el dominio práctico de los comandos de Microsoft Word aplicados a la gestión administrativa moderna, fortaleciendo la autonomía y calidad en cada puesto de trabajo.',
      'Requisito uno: Presentar currículum vitae actualizado.',
      'Requisito dos: Completar la ficha de inscripción digital.',
      'Requisito tres: Aprobar la evaluación práctica de aula.',
    ];
    doc = new Document({
      sections: [
        {
          properties: pageProperties,
          children: lines.map(
            (text) =>
              new Paragraph({
                alignment: AlignmentType.LEFT,
                spacing: { line: 240, after: 120 },
                children: [new TextRun({ text, font: 'Arial', size: 22 })],
              })
          ),
        },
      ],
    });
    fileName = 'Plantilla_W3_Comunicado.docx';
  } else if (templateId === 'W6') {
    doc = new Document({
      sections: [
        {
          properties: pageProperties,
          children: [
            new Paragraph({
              spacing: { line: 240, after: 120 },
              children: [
                new TextRun({
                  text: '      LA FUNDACIÓN INFORMA QUE A PARTIR DEL PRÓXIMO LUNES TODOS LOS INFORMES DEBERÁN ENTREGARSE EN FORMATO DIGITAL A LA COORDINACIÓN ADMINISTRATIVA, RESPETANDO LOS ESTÁNDARES DE PRESENTACIÓN DEFINIDOS POR LA INSTITUCIÓN PARA TODAS LAS ÁREAS.',
                  font: 'Comic Sans MS',
                  size: 30, // 15 pt
                  color: 'FF0000',
                  underline: { type: UnderlineType.SINGLE },
                }),
              ],
            }),
          ],
        },
      ],
    });
    fileName = 'Plantilla_W6_Saneamiento.docx';
  } else if (templateId === 'W7') {
    const borderStyle = {
      style: BorderStyle.SINGLE,
      size: 6,
      color: 'CBD5E1',
    };
    const cellBorders = {
      top: borderStyle,
      bottom: borderStyle,
      left: borderStyle,
      right: borderStyle,
    };

    const makeRow = (cells: string[], isHeader = false) =>
      new TableRow({
        children: cells.map(
          (txt) =>
            new TableCell({
              borders: cellBorders,
              children: [
                new Paragraph({
                  alignment: AlignmentType.LEFT,
                  children: [
                    new TextRun({
                      text: txt,
                      font: 'Arial',
                      size: 22,
                      bold: isHeader,
                    }),
                  ],
                }),
              ],
            })
        ),
      });

    doc = new Document({
      sections: [
        {
          properties: pageProperties,
          children: [
            new Paragraph({
              spacing: { after: 200, line: 276 },
              children: [
                new TextRun({
                  text: 'El formulario administrativo fue ingresado con un código ERRÓNEO en el sistema. Se solicita corregir todo registro ERRÓNEO antes del cierre de jornada para evitar un reporte ERRÓNEO.',
                  font: 'Arial',
                  size: 22,
                }),
              ],
            }),
            new Table({
              width: { size: 100, type: WidthType.PERCENTAGE },
              rows: [
                makeRow(['N°', 'Nombre del Participante', 'Cargo Administrativo', 'Estado'], true),
                makeRow(['01', 'María José Contreras', 'Asistente Contable', 'Aprobado']),
                makeRow(['02', 'Carlos Soto Méndez', 'Recepcionista Ejecutivo', 'En Curso']),
              ],
            }),
          ],
        },
      ],
    });
    fileName = 'Plantilla_W7_Reemplazar_Tablas.docx';
  } else {
    const lines = activity.wordDocxSpec?.templateParagraphs ?? [activity.enunciado];
    doc = new Document({
      sections: [
        {
          properties: pageProperties,
          children: lines.map(
            (text) =>
              new Paragraph({
                spacing: { after: 120, line: 240 },
                children: [new TextRun({ text, font: 'Arial', size: 22 })],
              })
          ),
        },
      ],
    });
  }

  const blob = await Packer.toBlob(doc);
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
