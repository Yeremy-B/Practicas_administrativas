import { useState } from 'react';
import { CheckCircle2, Plus, Search, Trash2, AlertCircle } from 'lucide-react';
import type { Activity, JournalRowInput, RemuneracionesInput } from '../../types';
import { parseChileanNumber } from '../../lib/excelEngine';

interface AccountingWorkspaceProps {
  activity: Activity;
  planDeCuentas: string[];
  classificationAnswers: Record<string, string>;
  onClassificationChange: (next: Record<string, string>) => void;
  journalRows: JournalRowInput[];
  onJournalRowsChange: (next: JournalRowInput[]) => void;
  remuneracionesInput: RemuneracionesInput;
  onRemuneracionesChange: (next: RemuneracionesInput) => void;
}

export function AccountingWorkspace({
  activity,
  planDeCuentas,
  classificationAnswers,
  onClassificationChange,
  journalRows,
  onJournalRowsChange,
  remuneracionesInput,
  onRemuneracionesChange,
}: AccountingWorkspaceProps) {
  const [searchTerm, setSearchTerm] = useState('');

  // --- Mode 1: Clasificación (C1) or Naturaleza (C2) ---
  if (activity.tipo === 'clasificacion' || activity.tipo === 'naturaleza') {
    const cuentas = activity.cuentas ?? [];
    const options = activity.opcionesClasificacion ?? ['Activo', 'Pasivo', 'Pérdida', 'Ganancia'];
    const answeredCount = cuentas.filter((c) => Boolean(classificationAnswers[c.nombre])).length;

    const filteredCuentas = searchTerm.trim()
      ? cuentas.filter((c) => c.nombre.toLowerCase().includes(searchTerm.trim().toLowerCase()))
      : cuentas;

    const handleSelect = (accountName: string, option: string) => {
      onClassificationChange({
        ...classificationAnswers,
        [accountName]: option,
      });
    };

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-slate-50/70">
          <div className="text-sm text-slate-700 tabular-nums">
            Respondidas:{' '}
            <strong className="font-semibold text-slate-900">
              {answeredCount} / {cuentas.length}
            </strong>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar cuenta..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-white border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0F4C5C]/25 focus:border-[#0F4C5C]"
            />
          </div>
        </div>

        <div className="overflow-x-auto max-h-[600px] overflow-y-auto divide-y divide-slate-100">
          {filteredCuentas.map((cuenta, idx) => {
            const selected = classificationAnswers[cuenta.nombre] || '';
            return (
              <div
                key={`${cuenta.nombre}-${idx}`}
                className="px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-50/60 transition-colors"
              >
                <div className="flex items-baseline gap-2.5 min-w-0">
                  <span className="text-xs font-mono text-slate-400 tabular-nums w-6 shrink-0">
                    {cuentas.indexOf(cuenta) + 1}.
                  </span>
                  <span className="text-sm font-medium text-slate-900">{cuenta.nombre}</span>
                </div>

                <div
                  className={`grid gap-1.5 shrink-0 ${
                    options.length === 2 ? 'grid-cols-2 sm:w-56' : 'grid-cols-2 sm:grid-cols-4 sm:w-88'
                  }`}
                >
                  {options.map((opt) => {
                    const isActive = selected === opt;
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => handleSelect(cuenta.nombre, opt)}
                        className={`px-2.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap cursor-pointer min-h-[38px] ${
                          isActive
                            ? 'bg-[#0F4C5C] text-white border-[#0F4C5C]'
                            : 'bg-white text-slate-700 border-slate-200 hover:border-[#0F4C5C]/50 hover:bg-[#EDF5F7]/50'
                        }`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
          {filteredCuentas.length === 0 && (
            <div className="p-8 text-center text-sm text-slate-500">
              No se encontraron cuentas con «{searchTerm}».
            </div>
          )}
        </div>
      </div>
    );
  }

  // --- Mode 2: Libro Diario (C3) ---
  if (activity.tipo === 'libro_diario') {
    const totalDebe = journalRows.reduce((acc, r) => acc + (parseChileanNumber(r.debe) ?? 0), 0);
    const totalHaber = journalRows.reduce((acc, r) => acc + (parseChileanNumber(r.haber) ?? 0), 0);
    const diff = Math.abs(totalDebe - totalHaber);
    const isBalanced = totalDebe > 0 && diff <= 1;

    const updateRow = (id: string, field: keyof JournalRowInput, value: string) => {
      onJournalRowsChange(
        journalRows.map((row) => (row.id === id ? { ...row, [field]: value } : row))
      );
    };

    const addRow = () => {
      onJournalRowsChange([
        ...journalRows,
        {
          id: `row_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          fecha: '',
          cuenta: '',
          glosa: '',
          debe: '',
          haber: '',
        },
      ]);
    };

    const removeRow = (id: string) => {
      if (journalRows.length <= 2) return;
      onJournalRowsChange(journalRows.filter((r) => r.id !== id));
    };

    return (
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden space-y-0">
        <datalist id="plan-cuentas-list">
          {planDeCuentas.map((c) => (
            <option key={c} value={c} />
          ))}
        </datalist>

        <div className="p-4 border-b border-slate-200 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Libro Diario</h3>
            <p className="text-xs text-slate-500">
              Escribe el nombre de la cuenta para ver sugerencias del plan de cuentas chileno.
            </p>
          </div>
          <button
            type="button"
            onClick={addRow}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F4C5C] bg-[#EDF5F7] hover:bg-[#DDEBEF] rounded-lg transition-colors cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Agregar fila
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[680px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-3 w-24">Fecha</th>
                <th className="py-2.5 px-3 w-48">Cuenta</th>
                <th className="py-2.5 px-3">Glosa</th>
                <th className="py-2.5 px-3 w-32 text-right">Debe ($)</th>
                <th className="py-2.5 px-3 w-32 text-right">Haber ($)</th>
                <th className="py-2.5 px-2 w-10" />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {journalRows.map((row) => (
                <tr key={row.id} className="hover:bg-slate-50/40">
                  <td className="p-2">
                    <input
                      type="text"
                      value={row.fecha}
                      onChange={(e) => updateRow(row.id, 'fecha', e.target.value)}
                      placeholder="02/04"
                      className="w-full px-2.5 py-2 text-xs font-mono bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      list="plan-cuentas-list"
                      value={row.cuenta}
                      onChange={(e) => updateRow(row.id, 'cuenta', e.target.value)}
                      placeholder="Ej. Caja, Ventas..."
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      value={row.glosa}
                      onChange={(e) => updateRow(row.id, 'glosa', e.target.value)}
                      placeholder="Glosa del asiento..."
                      className="w-full px-2.5 py-2 text-xs bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.debe}
                      onChange={(e) => updateRow(row.id, 'debe', e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-2 text-xs font-mono text-right tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={row.haber}
                      onChange={(e) => updateRow(row.id, 'haber', e.target.value)}
                      placeholder="0"
                      className="w-full px-2.5 py-2 text-xs font-mono text-right tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2 text-center">
                    <button
                      type="button"
                      onClick={() => removeRow(row.id)}
                      disabled={journalRows.length <= 2}
                      title="Eliminar fila"
                      className="p-1.5 text-slate-400 hover:text-red-600 disabled:opacity-30 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* Live Totals Footer */}
        <div className="p-4 border-t border-slate-200 bg-slate-50 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs font-medium">
            {isBalanced ? (
              <>
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span className="text-emerald-700">Asientos cuadrados (Debe = Haber)</span>
              </>
            ) : (
              <>
                <AlertCircle className="w-4 h-4 text-amber-600" />
                <span className="text-slate-700 tabular-nums">
                  {totalDebe === 0 && totalHaber === 0
                    ? 'Ingresa los montos en Debe y Haber'
                    : `Descuadre actual: $${Math.round(diff).toLocaleString('es-CL')}`}
                </span>
              </>
            )}
          </div>

          <div className="flex items-center gap-6 text-sm font-mono tabular-nums">
            <div>
              <span className="text-xs text-slate-500 mr-2">Total Debe:</span>
              <strong className="text-slate-900">${Math.round(totalDebe).toLocaleString('es-CL')}</strong>
            </div>
            <div>
              <span className="text-xs text-slate-500 mr-2">Total Haber:</span>
              <strong className="text-slate-900">${Math.round(totalHaber).toLocaleString('es-CL')}</strong>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // --- Mode 3: Remuneraciones AFP (C4) ---
  const workers = activity.trabajadores ?? [];
  const tasas = activity.tasasAfp ?? [];

  return (
    <div className="space-y-5">
      {/* Reference AFP rates */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-2">
        <p className="text-xs font-semibold text-slate-700">Tabla de referencia — Tasas AFP del ejercicio</p>
        <div className="flex flex-wrap gap-6 text-sm text-slate-700 tabular-nums">
          {tasas.map((t) => (
            <span key={t.afp}>
              <strong className="font-semibold text-slate-900">{t.afp}:</strong> {t.tasa.toString().replace('.', ',')}%
            </span>
          ))}
        </div>
      </div>

      {/* Workers calculation table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 bg-slate-50/70">
          <h3 className="text-sm font-semibold text-slate-900">1. Cálculo de descuento por trabajador</h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm border-collapse min-w-[600px]">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                <th className="py-2.5 px-3">Trabajador</th>
                <th className="py-2.5 px-3 text-right">Sueldo Base</th>
                <th className="py-2.5 px-3">AFP</th>
                <th className="py-2.5 px-3 w-28 text-right">% AFP</th>
                <th className="py-2.5 px-3 w-36 text-right">Descuento ($)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {workers.map((w) => (
                <tr key={w.nombre} className="hover:bg-slate-50/50">
                  <td className="py-2.5 px-3">
                    <p className="font-medium text-slate-900">{w.nombre}</p>
                    <p className="text-xs text-slate-500">{w.cargo}</p>
                  </td>
                  <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800">
                    ${w.sueldoBase.toLocaleString('es-CL')}
                  </td>
                  <td className="py-2.5 px-3 text-slate-700 font-medium">{w.afp}</td>
                  <td className="p-2">
                    <input
                      type="text"
                      value={remuneracionesInput.workerRates[w.nombre] ?? ''}
                      onChange={(e) =>
                        onRemuneracionesChange({
                          ...remuneracionesInput,
                          workerRates: {
                            ...remuneracionesInput.workerRates,
                            [w.nombre]: e.target.value,
                          },
                        })
                      }
                      placeholder="Ej. 11,27%"
                      className="w-full px-2.5 py-1.5 text-xs font-mono text-right tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                  <td className="p-2">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={remuneracionesInput.workerDiscounts[w.nombre] ?? ''}
                      onChange={(e) =>
                        onRemuneracionesChange({
                          ...remuneracionesInput,
                          workerDiscounts: {
                            ...remuneracionesInput.workerDiscounts,
                            [w.nombre]: e.target.value,
                          },
                        })
                      }
                      placeholder="Ej. 281750"
                      className="w-full px-2.5 py-1.5 text-xs font-mono text-right tabular-nums bg-white border border-slate-200 rounded-md focus:outline-none focus:border-[#0F4C5C]"
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Consolidated AFP totals */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900">2. Total a pagar por cada AFP (Previred)</h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {tasas.map((t) => (
            <label key={t.afp} className="block space-y-1">
              <span className="text-xs font-medium text-slate-700">Total AFP {t.afp} ($)</span>
              <input
                type="text"
                inputMode="numeric"
                value={remuneracionesInput.afpTotals[t.afp] ?? ''}
                onChange={(e) =>
                  onRemuneracionesChange({
                    ...remuneracionesInput,
                    afpTotals: {
                      ...remuneracionesInput.afpTotals,
                      [t.afp]: e.target.value,
                    },
                  })
                }
                placeholder="Monto total CLP"
                className="w-full px-3 py-2 text-sm font-mono text-right tabular-nums bg-white border border-slate-200 rounded-lg focus:outline-none focus:border-[#0F4C5C]"
              />
            </label>
          ))}
        </div>
      </div>
    </div>
  );
}
