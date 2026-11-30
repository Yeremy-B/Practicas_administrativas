import { useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, FileSpreadsheet, FunctionSquare, Upload } from 'lucide-react';
import type { Activity, ParsedExcelWorkbook } from '../../types';
import {
  colIndexToLetter,
  downloadExcelTemplate,
  evaluateExcelGrid,
  parseUploadedExcelFile,
} from '../../lib/excelEngine';

interface ExcelWorkspaceProps {
  activity: Activity;
  mode: 'grid' | 'xlsx';
  onModeChange: (mode: 'grid' | 'xlsx') => void;
  gridData: Record<string, string>;
  onGridDataChange: (next: Record<string, string>) => void;
  uploadedWorkbook: ParsedExcelWorkbook | null;
  onUploadedWorkbookChange: (wb: ParsedExcelWorkbook | null) => void;
}

export function ExcelWorkspace({
  activity,
  mode,
  onModeChange,
  gridData,
  onGridDataChange,
  uploadedWorkbook,
  onUploadedWorkbookChange,
}: ExcelWorkspaceProps) {
  const spec = activity.excelSpec;
  const [selectedCell, setSelectedCell] = useState<string>(spec?.targetCells[0]?.cell || 'C2');
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const targetCellSet = useMemo(
    () => new Set((spec?.targetCells ?? []).map((t) => t.cell.toUpperCase())),
    [spec]
  );

  const evaluatedGrid = useMemo(() => evaluateExcelGrid(gridData), [gridData]);

  if (!spec) return null;

  const numCols = spec.headers.length;
  const numRows = spec.rows.length + 1; // +1 for header row 1

  const handleCellChange = (cellRef: string, val: string) => {
    onGridDataChange({
      ...gridData,
      [cellRef]: val,
    });
  };

  const handleFileUpload = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    if (!file.name.toLowerCase().endsWith('.xlsx') && !file.name.toLowerCase().endsWith('.xls')) {
      setUploadError('Por favor sube un archivo Excel válido (.xlsx).');
      return;
    }
    try {
      const parsed = await parseUploadedExcelFile(file);
      onUploadedWorkbookChange(parsed);
    } catch (err) {
      console.error(err);
      setUploadError('No pudimos leer el archivo .xlsx. Asegúrate de guardarlo en formato Libro de Excel (.xlsx).');
    }
  };

  const formatDisplayVal = (val: string | number | null | undefined, cellRef: string): string => {
    if (val === null || val === undefined || val === '') return '';
    if (typeof val === 'number') {
      // Display rates cleanly as percentage if it's a small decimal between 0 and 1
      const targetInfo = spec.targetCells.find((t) => t.cell.toUpperCase() === cellRef);
      if (
        (val > 0 && val < 1 && (targetInfo?.tolerance ?? 1) < 0.01) ||
        (val > 0 && val < 0.5 && (cellRef.startsWith('F') || cellRef.startsWith('H')) && ['E6', 'E7'].includes(activity.baseId || activity.id))
      ) {
        return `${(val * 100).toFixed(2).replace('.', ',')}%`;
      }
      if (Number.isInteger(val)) return val.toLocaleString('es-CL');
      return val.toLocaleString('es-CL', { maximumFractionDigits: 2 });
    }
    return String(val);
  };

  const activeRaw = gridData[selectedCell] ?? '';
  const activeEvaluated = evaluatedGrid[selectedCell]?.value;

  return (
    <div className="space-y-4">
      {/* Mode selector bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => onModeChange('grid')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'grid'
                ? 'bg-white text-[#0F4C5C] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Hoja interactiva aquí
          </button>
          <button
            type="button"
            onClick={() => onModeChange('xlsx')}
            className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors whitespace-nowrap cursor-pointer ${
              mode === 'xlsx'
                ? 'bg-white text-[#0F4C5C] shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Trabajar en Excel (.xlsx)
          </button>
        </div>

        <button
          type="button"
          onClick={() => downloadExcelTemplate(activity)}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#0F4C5C] bg-white border border-slate-200 hover:border-[#0F4C5C]/50 rounded-lg transition-colors whitespace-nowrap cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          Descargar plantilla .xlsx
        </button>
      </div>

      {mode === 'grid' ? (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Formula bar */}
          <div className="p-3 border-b border-slate-200 bg-slate-50 flex items-center gap-2.5">
            <div className="px-2.5 py-1.5 text-xs font-mono font-semibold text-[#0F4C5C] bg-white border border-slate-200 rounded-md min-w-[54px] text-center shrink-0">
              {selectedCell}
            </div>
            <FunctionSquare className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              type="text"
              value={activeRaw}
              onChange={(e) => handleCellChange(selectedCell, e.target.value)}
              placeholder="Escribe una fórmula iniciando con = (ej. =B2*19% o =SUMA(B2:F2))"
              className="flex-1 px-3 py-1.5 text-sm font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/20 focus:border-[#0F4C5C]"
            />
            {activeRaw.startsWith('=') && (
              <span className="hidden sm:inline text-xs font-mono text-slate-500 tabular-nums shrink-0">
                = {formatDisplayVal(activeEvaluated, selectedCell)}
              </span>
            )}
          </div>

          {/* Interactive Spreadsheet Grid */}
          <div className="overflow-x-auto max-h-[540px] overflow-y-auto">
            <table className="w-full border-collapse text-xs">
              <thead>
                <tr className="bg-slate-100/90 border-b border-slate-200 sticky top-0 z-10">
                  <th className="w-10 py-1.5 px-2 text-center font-mono font-semibold text-slate-500 border-r border-slate-200">
                    #
                  </th>
                  {Array.from({ length: numCols }).map((_, cIdx) => (
                    <th
                      key={cIdx}
                      className="py-1.5 px-2.5 text-center font-mono font-semibold text-slate-600 border-r border-slate-200 min-w-[110px]"
                    >
                      {colIndexToLetter(cIdx)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {Array.from({ length: numRows }).map((_, rIdx) => {
                  const rowNum = rIdx + 1;
                  const isHeaderRow = rowNum === 1;
                  return (
                    <tr key={rowNum} className="border-b border-slate-200/80">
                      <td className="py-1.5 px-2 text-center font-mono text-slate-400 bg-slate-50 border-r border-slate-200 select-none">
                        {rowNum}
                      </td>
                      {Array.from({ length: numCols }).map((__, cIdx) => {
                        const cellRef = `${colIndexToLetter(cIdx)}${rowNum}`;
                        const isTarget = targetCellSet.has(cellRef);
                        const isSelected = selectedCell === cellRef;
                        const rawVal = gridData[cellRef] ?? '';
                        const evalCell = evaluatedGrid[cellRef];
                        const displayVal = isSelected
                          ? rawVal
                          : rawVal.startsWith('=')
                            ? formatDisplayVal(evalCell?.value, cellRef)
                            : formatDisplayVal(evalCell?.value ?? rawVal, cellRef);
                        const isNum = typeof evalCell?.value === 'number';

                        return (
                          <td
                            key={cellRef}
                            onClick={() => setSelectedCell(cellRef)}
                            className={`p-0 border-r border-slate-200/80 transition-colors ${
                              isHeaderRow
                                ? 'bg-slate-50 font-semibold text-slate-800'
                                : isTarget
                                  ? 'bg-[#EDF5F7]/70'
                                  : 'bg-white'
                            } ${isSelected ? 'ring-2 ring-inset ring-[#0F4C5C]' : ''}`}
                          >
                            {isHeaderRow ? (
                              <div className="px-2.5 py-2 text-slate-800 whitespace-nowrap">
                                {rawVal}
                              </div>
                            ) : (
                              <input
                                type="text"
                                value={displayVal}
                                onFocus={() => setSelectedCell(cellRef)}
                                onChange={(e) => handleCellChange(cellRef, e.target.value)}
                                readOnly={!isTarget && rawVal !== '' && !rawVal.startsWith('=')}
                                aria-label={`Celda ${cellRef}`}
                                className={`w-full px-2.5 py-2 text-xs bg-transparent focus:outline-none ${
                                  isSelected ? 'font-mono text-slate-900' : isNum ? 'font-mono text-right tabular-nums text-slate-900' : 'text-slate-800'
                                } ${
                                  !isTarget && rawVal !== '' ? 'cursor-default text-slate-700' : 'cursor-text'
                                }`}
                                placeholder={isTarget ? '=fórmula' : ''}
                              />
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="px-4 py-2.5 bg-slate-50 border-t border-slate-200 text-xs text-slate-500 flex flex-wrap items-center justify-between gap-2">
            <span>
              Las celdas destacadas en celeste suave son las que debes completar con fórmulas (acepta funciones en español o inglés y punto y coma <code className="font-mono">;</code>).
            </span>
            <span className="tabular-nums font-medium text-slate-700">
              {spec.targetCells.filter((t) => (gridData[t.cell.toUpperCase()] || '').trim().length > 0).length} / {spec.targetCells.length} celdas completas
            </span>
          </div>
        </div>
      ) : (
        /* Mode B: Download .xlsx template, work in real Excel, upload .xlsx */
        <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
          <div className="space-y-2">
            <h3 className="font-display text-base font-bold text-slate-900">
              Trabaja en Microsoft Excel y sube tu archivo .xlsx
            </h3>
            <p className="text-sm text-slate-600 leading-relaxed">
              1. Descarga la plantilla Excel con los datos listos. 2. Completa tus fórmulas en Excel y guarda los cambios. 3. Sube tu archivo aquí: leeremos cada fórmula y resultado automáticamente.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => downloadExcelTemplate(activity)}
              className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold text-[#0F4C5C] bg-[#EDF5F7] hover:bg-[#DDEBEF] rounded-lg transition-colors cursor-pointer"
            >
              <Download className="w-4 h-4" />
              Paso 1: Descargar plantilla .xlsx
            </button>
          </div>

          <div
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              void handleFileUpload(e.dataTransfer.files?.[0]);
            }}
            className="border-2 border-dashed border-slate-300 hover:border-[#0F4C5C] rounded-xl p-8 text-center space-y-3 transition-colors cursor-pointer bg-slate-50/50"
          >
            <input
              ref={fileInputRef}
              type="file"
              accept=".xlsx,.xls"
              className="hidden"
              onChange={(e) => void handleFileUpload(e.target.files?.[0])}
            />
            <div className="w-11 h-11 rounded-lg bg-white border border-slate-200 flex items-center justify-center mx-auto text-[#0F4C5C]">
              <Upload className="w-5 h-5" />
            </div>
            <div className="space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                Paso 2: Haz clic o arrastra tu archivo .xlsx terminado aquí
              </p>
              <p className="text-xs text-slate-500">
                Compatible con Microsoft Excel, LibreOffice Calc y Google Sheets exportado a .xlsx
              </p>
            </div>
          </div>

          {uploadError && (
            <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              {uploadError}
            </p>
          )}

          {uploadedWorkbook && (
            <div className="space-y-3 pt-2 border-t border-slate-100">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>Archivo cargado: {uploadedWorkbook.fileName}</span>
                </div>
                <span className="text-xs text-slate-500">
                  Hojas: {(uploadedWorkbook.sheetNames ?? []).join(', ')}
                </span>
              </div>

              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-left text-slate-600">
                      <th className="py-2 px-3">Celda</th>
                      <th className="py-2 px-3">Descripción</th>
                      <th className="py-2 px-3">Fórmula detectada</th>
                      <th className="py-2 px-3 text-right">Valor calculado</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {spec.targetCells.slice(0, 12).map((tc) => {
                      const cell = uploadedWorkbook.cells[tc.cell.toUpperCase()];
                      return (
                        <tr key={tc.cell}>
                          <td className="py-2 px-3 font-mono font-semibold text-[#0F4C5C]">{tc.cell}</td>
                          <td className="py-2 px-3 text-slate-700">{tc.label}</td>
                          <td className="py-2 px-3 font-mono text-slate-700">
                            {cell?.formula ? `=${cell.formula}` : <span className="text-slate-400">Sin fórmula</span>}
                          </td>
                          <td className="py-2 px-3 font-mono text-right tabular-nums text-slate-900">
                            {formatDisplayVal(cell?.value, tc.cell.toUpperCase()) || '—'}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {spec.targetCells.length > 12 && (
                <p className="text-xs text-slate-500 flex items-center gap-1.5">
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Se muestran las primeras 12 celdas; al revisar se evaluarán las {spec.targetCells.length} celdas del ejercicio.
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
