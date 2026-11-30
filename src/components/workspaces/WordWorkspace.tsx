import { useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  Trash2,
  Upload,
} from 'lucide-react';
import type { Activity, ParsedWordDocument } from '../../types';
import { downloadWordTemplate, parseDocxWithJSZip } from '../../lib/wordDocxEngine';

interface WordWorkspaceProps {
  activity: Activity;
  wordDoc: ParsedWordDocument | null;
  onWordDocChange: (doc: ParsedWordDocument | null) => void;
}

export function WordWorkspace({
  activity,
  wordDoc,
  onWordDocChange,
}: WordWorkspaceProps) {
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const hasTemplate = Boolean(activity.wordDocxSpec?.templateId);

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    setUploadError(null);
    try {
      await downloadWordTemplate(activity);
    } catch (err) {
      setUploadError(
        err instanceof Error
          ? err.message
          : 'No se pudo generar la plantilla .docx. Intenta nuevamente.'
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const handleFileChange = async (file: File | undefined) => {
    if (!file) return;
    setUploadError(null);
    setLoading(true);
    try {
      const parsed = await parseDocxWithJSZip(file);
      onWordDocChange(parsed);
    } catch (err) {
      onWordDocChange(null);
      setUploadError(
        err instanceof Error
          ? err.message
          : 'Guarda tu archivo como Documento de Word (.docx) con F12 y vuelve a subirlo'
      );
    } finally {
      setLoading(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const wordCount = wordDoc
    ? wordDoc.plainText.split(/\s+/).filter(Boolean).length
    : 0;
  const nonEmptyParagraphs = wordDoc
    ? wordDoc.paragraphs.filter((p) => !p.isEmpty).length
    : 0;
  const cleanupIssues = wordDoc
    ? wordDoc.cleanup.emptyParagraphsBetweenContent +
      wordDoc.cleanup.paragraphsWithDoubleSpaces +
      wordDoc.cleanup.paragraphsWithLeadingSpaces +
      wordDoc.cleanup.paragraphsWithLeadingTabs
    : 0;

  return (
    <div className="bg-white border border-slate-200 rounded-xl p-6 space-y-6">
      {/* Step 1: Download starter template if the activity includes one */}
      {hasTemplate && (
        <div className="p-4 sm:p-5 rounded-xl bg-[#EDF5F7]/70 border border-[#0F4C5C]/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900">
              1. Descarga la plantilla base de Word (.docx)
            </p>
            <p className="text-xs text-slate-600 leading-relaxed">
              Ábrela en Microsoft Word, aplica las instrucciones paso a paso y guárdala como{' '}
              <code className="font-mono text-slate-800">.docx</code> con <kbd className="font-mono font-semibold text-slate-800">F12</kbd>.
            </p>
          </div>
          <button
            type="button"
            disabled={downloadingTemplate}
            onClick={() => void handleDownloadTemplate()}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {downloadingTemplate ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>
              {downloadingTemplate ? 'Generando...' : 'Descargar plantilla .docx'}
            </span>
          </button>
        </div>
      )}

      {/* Step 2: Upload finished .docx */}
      <div className="space-y-3">
        <div className="space-y-1">
          <h3 className="text-base font-semibold text-slate-900">
            {hasTemplate
              ? '2. Sube tu documento Word terminado (.docx)'
              : 'Sube tu documento Word terminado (.docx)'}
          </h3>
          <p className="text-sm text-slate-600 leading-relaxed">
            Inspeccionamos directamente el formato real de tu archivo Word (tamaño de hoja, márgenes en cm, fuentes, colores, alineación, interlineado, estilos, tablas y limpieza con ¶).
          </p>
        </div>

        <input
          ref={fileRef}
          type="file"
          accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
          onChange={(e) => void handleFileChange(e.target.files?.[0])}
          className="hidden"
        />

        {!wordDoc ? (
          <button
            type="button"
            disabled={loading}
            onClick={() => fileRef.current?.click()}
            className="w-full border-2 border-dashed border-slate-300 hover:border-[#0F4C5C] bg-slate-50/70 hover:bg-[#EDF5F7]/40 rounded-xl p-8 flex flex-col items-center justify-center gap-3 transition-colors cursor-pointer"
          >
            <div className="w-12 h-12 rounded-xl bg-white border border-slate-200 flex items-center justify-center text-[#0F4C5C]">
              {loading ? (
                <Loader2 className="w-6 h-6 animate-spin" />
              ) : (
                <Upload className="w-6 h-6" />
              )}
            </div>
            <div className="text-center space-y-1">
              <p className="text-sm font-semibold text-slate-900">
                {loading
                  ? 'Analizando formato interno del documento .docx...'
                  : 'Haz clic para seleccionar tu archivo .docx'}
              </p>
              <p className="text-xs text-slate-500">
                Solo archivos Word (.docx) · No se aceptan .doc antiguos, .pdf ni .rtf
              </p>
            </div>
          </button>
        ) : (
          <div className="space-y-4">
            {/* Uploaded file bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 p-4 rounded-xl bg-emerald-50/70 border border-emerald-200">
              <div className="flex items-center gap-3 min-w-0">
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-emerald-950 truncate">
                    {wordDoc.fileName}
                  </p>
                  <p className="text-xs text-emerald-800 tabular-nums">
                    {wordCount} palabras · {nonEmptyParagraphs} párrafos · {wordDoc.tables.length}{' '}
                    tabla(s)
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-medium text-[#0F4C5C] bg-white border border-slate-200 hover:border-[#0F4C5C] rounded-lg transition-colors cursor-pointer"
                >
                  Cambiar archivo
                </button>
                <button
                  type="button"
                  onClick={() => onWordDocChange(null)}
                  aria-label="Quitar archivo"
                  className="p-1.5 text-slate-500 hover:text-red-600 rounded-lg cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Detected OOXML technical summary */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1">
                <p className="font-semibold text-slate-700">Página y orientación</p>
                <p className="text-slate-600 tabular-nums">
                  {wordDoc.page.widthCm ?? '—'} × {wordDoc.page.heightCm ?? '—'} cm (
                  {wordDoc.page.orientation === 'landscape' ? 'Horizontal' : 'Vertical'})
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1">
                <p className="font-semibold text-slate-700">Márgenes (cm)</p>
                <p className="text-slate-600 tabular-nums">
                  Sup {wordDoc.page.marginTopCm ?? '—'} · Inf {wordDoc.page.marginBottomCm ?? '—'} · Izq{' '}
                  {wordDoc.page.marginLeftCm ?? '—'} · Der {wordDoc.page.marginRightCm ?? '—'}
                </p>
              </div>
              <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-3 space-y-1">
                <p className="font-semibold text-slate-700">Auditoría rápida (¶)</p>
                <p
                  className={`tabular-nums ${
                    cleanupIssues === 0 ? 'text-emerald-700 font-medium' : 'text-amber-700'
                  }`}
                >
                  {cleanupIssues === 0
                    ? 'Sin doble Enter ni espacios fantasma'
                    : `${cleanupIssues} detalle(s) de limpieza detectado(s)`}
                </p>
              </div>
            </div>

            {/* Text preview */}
            <div className="border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center gap-2 text-xs font-medium text-slate-600">
                <FileText className="w-3.5 h-3.5 text-[#0F4C5C]" />
                <span>Contenido detectado en tu documento</span>
              </div>
              <div className="p-4 sm:p-5 max-h-72 overflow-y-auto space-y-2 text-sm text-slate-800 bg-white">
                {wordDoc.paragraphs
                  .filter((p) => !p.isEmpty)
                  .slice(0, 30)
                  .map((p) => (
                    <p
                      key={p.index}
                      className={`leading-relaxed ${
                        p.canonicalStyle === 'Heading1'
                          ? 'text-base font-bold text-[#0F4C5C] pt-1'
                          : p.canonicalStyle === 'Heading2'
                            ? 'text-sm font-bold text-slate-900 pt-1'
                            : 'text-sm text-slate-700'
                      }`}
                    >
                      {p.trimmedText}
                    </p>
                  ))}
                {nonEmptyParagraphs === 0 && (
                  <p className="text-xs text-slate-400 italic">
                    El documento no contiene párrafos con texto visible.
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {uploadError && (
          <div className="flex items-start gap-2.5 p-3.5 rounded-lg bg-red-50 border border-red-200 text-xs sm:text-sm text-red-800">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
            <span>{uploadError}</span>
          </div>
        )}
      </div>
    </div>
  );
}
