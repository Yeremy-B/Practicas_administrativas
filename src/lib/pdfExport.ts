import { jsPDF } from 'jspdf';
import type { Activity } from '../types';

/**
 * Generates a clean classroom handout PDF with title, objective, theory, case prompt, and data.
 * NEVER includes the solution or rubric.
 */
export function downloadActivityPdf(activity: Activity): void {
  const doc = new jsPDF({ unit: 'mm', format: 'letter' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const margin = 16;
  const contentWidth = pageWidth - margin * 2;
  let y = 18;

  const ensureSpace = (needed: number) => {
    if (y + needed > pageHeight - 18) {
      doc.addPage();
      y = 18;
    }
  };

  // Header bar
  doc.setFillColor(15, 76, 92); // Petroleum blue
  doc.rect(0, 0, pageWidth, 24, 'F');
  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(13);
  doc.text('Práctica Administrativa — Guía de Actividad', margin, 11);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const moduleNames: Record<string, string> = {
    contabilidad: 'Módulo: Contabilidad',
    excel: 'Módulo: Excel',
    word: 'Módulo: Word',
  };
  doc.text(`${moduleNames[activity.modulo] || activity.modulo}  |  Curso Asistente Administrativo Contable`, margin, 18);

  y = 34;

  // Title
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  const titleWithTime = activity.tiempoEstimado
    ? `${activity.titulo} (${activity.tiempoEstimado})`
    : activity.titulo;
  const titleLines = doc.splitTextToSize(titleWithTime, contentWidth);
  doc.text(titleLines, margin, y);
  y += titleLines.length * 6.5 + 4;

  const addSection = (heading: string, body: string) => {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text(heading, margin, y);
    y += 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(body, contentWidth);
    for (const line of lines) {
      ensureSpace(6);
      doc.text(line, margin, y);
      y += 5;
    }
    y += 4;
  };

  addSection('Objetivo de aprendizaje', activity.objetivo);
  if (activity.contextoLaboral) {
    addSection('Contexto laboral', activity.contextoLaboral);
  }
  addSection('Concepto y teoría clave', activity.teoria);
  addSection('Enunciado del caso', activity.enunciado);

  if (activity.textoBase) {
    addSection('Texto base en bruto (para transcribir y formatear)', activity.textoBase);
  }

  if (activity.instrucciones && activity.instrucciones.length > 0) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Instrucciones paso a paso', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    activity.instrucciones.forEach((step, idx) => {
      const lines = doc.splitTextToSize(`${idx + 1}. ${step}`, contentWidth - 4);
      ensureSpace(lines.length * 5.2 + 2);
      doc.text(lines, margin + 2, y);
      y += lines.length * 5.2 + 2;
    });
    y += 3;
  }

  if (activity.atajosUtiles && activity.atajosUtiles.length > 0) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Atajos útiles (Microsoft Word en español)', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    activity.atajosUtiles.forEach((sc) => {
      ensureSpace(6);
      doc.text(`• ${sc.accion}: ${sc.atajo}`, margin + 2, y);
      y += 5.5;
    });
    y += 3;
  }

  // Module-specific data (WITHOUT solutions!)
  if (activity.cuentas && activity.cuentas.length > 0) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Listado de cuentas a clasificar', margin, y);
    y += 6;

    const opts = (activity.opcionesClasificacion ?? []).join(' / ');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(9);
    doc.setTextColor(100, 116, 139);
    doc.text(`Marca una opción por cuenta: ${opts}`, margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    activity.cuentas.forEach((c, idx) => {
      ensureSpace(6);
      doc.text(`${idx + 1}. ${c.nombre}`, margin + 2, y);
      doc.setDrawColor(203, 213, 225);
      doc.line(margin + 110, y + 1, pageWidth - margin, y + 1);
      y += 6;
    });
  }

  if (activity.hechosEconomicos && activity.hechosEconomicos.length > 0) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Hechos económicos a registrar', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(30, 41, 59);
    activity.hechosEconomicos.forEach((ev, idx) => {
      const text = `${idx + 1}. [${ev.fecha}] ${ev.descripcion}`;
      const lines = doc.splitTextToSize(text, contentWidth - 4);
      ensureSpace(lines.length * 5.5 + 3);
      doc.text(lines, margin + 2, y);
      y += lines.length * 5.5 + 2;
    });
  }

  if (activity.tasasAfp && activity.trabajadores) {
    ensureSpace(20);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Tabla de tasas AFP y nómina de trabajadores', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    const tasasStr = activity.tasasAfp.map((t) => `${t.afp}: ${t.tasa}%`).join('   |   ');
    doc.text(`Tasas AFP: ${tasasStr}`, margin, y);
    y += 7;

    activity.trabajadores.forEach((w, idx) => {
      ensureSpace(6);
      doc.text(
        `${idx + 1}. ${w.nombre} (${w.cargo}) — Sueldo Base: $${w.sueldoBase.toLocaleString('es-CL')} — AFP: ${w.afp}`,
        margin + 2,
        y
      );
      y += 6;
    });
  }

  if (activity.excelSpec) {
    ensureSpace(16);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Datos del ejercicio (plantilla Excel)', margin, y);
    y += 6;

    const cols = activity.excelSpec.headers;
    const colW = Math.min(34, contentWidth / Math.max(1, cols.length));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    cols.forEach((h, i) => {
      doc.text(String(h).slice(0, 18), margin + i * colW, y);
    });
    y += 5;
    doc.setDrawColor(203, 213, 225);
    doc.line(margin, y - 3.5, pageWidth - margin, y - 3.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    activity.excelSpec.rows.forEach((row) => {
      ensureSpace(5.5);
      row.forEach((cell, i) => {
        const txt = cell === '' ? '________' : String(cell);
        doc.text(txt.slice(0, 22), margin + i * colW, y);
      });
      y += 5.2;
    });
  }

  if (activity.wordSpec) {
    ensureSpace(18);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(15, 76, 92);
    doc.text('Requisitos del documento Word (.docx)', margin, y);
    y += 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(30, 41, 59);
    const reqs: string[] = [
      `Extensión sugerida: al menos ${activity.wordSpec.minWords} palabras.`,
    ];
    if (activity.wordSpec.requireH1AndH2) reqs.push('Aplicar estilos de Word: Título 1 y Título 2.');
    else if (activity.wordSpec.minHeadings > 0) reqs.push('Incluir al menos un estilo de Título.');
    if (activity.wordSpec.requireBold) reqs.push('Utilizar negrita para destacar datos clave.');
    if (activity.wordSpec.requireList) reqs.push('Incluir una lista con viñetas o numeración.');
    if (activity.wordSpec.requireTable) reqs.push('Insertar una tabla bien estructurada.');
    activity.wordSpec.seccionesRequeridas.forEach((s) => reqs.push(`Sección requerida: ${s.nombre}.`));

    reqs.forEach((r) => {
      ensureSpace(6);
      doc.text(`• ${r}`, margin + 2, y);
      y += 5.5;
    });
  }

  // Footer
  doc.setFontSize(8);
  doc.setTextColor(148, 163, 184);
  doc.text('Práctica Administrativa · Material de práctica para estudiantes (sin pauta de solución)', margin, pageHeight - 10);

  const safeId = activity.id.replace(/[^a-zA-Z0-9_-]/g, '_');
  doc.save(`Actividad_${safeId}_Practica_Administrativa.pdf`);
}
