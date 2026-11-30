import { ArrowRight, BookOpenCheck, Calculator, FileSpreadsheet, FileText } from 'lucide-react';
import type { Activity, ModuleId } from '../types';

interface HomeViewProps {
  activities: Activity[];
  completedLevels: string[];
  unlockedLevels: string[];
  totalAttempts: number;
  onSelectModule: (mod: ModuleId) => void;
  onOpenProgress: () => void;
}

const MODULE_META: {
  id: ModuleId;
  title: string;
  subtitle: string;
  description: string;
  icon: typeof Calculator;
}[] = [
  {
    id: 'contabilidad',
    title: 'Contabilidad',
    subtitle: 'Plan de cuentas, Libro Diario y Remuneraciones',
    description:
      'Domina la clasificación de cuentas chilenas, saldos deudores y acreedores, asientos con IVA 19% y cálculos de AFP.',
    icon: Calculator,
  },
  {
    id: 'excel',
    title: 'Excel',
    subtitle: 'Desde Autosuma e IVA hasta BUSCARV y Tablas Dinámicas',
    description:
      'Practica en nuestra hoja interactiva o descarga la plantilla .xlsx, trabájala en Excel real y súbela para revisar tus fórmulas.',
    icon: FileSpreadsheet,
  },
  {
    id: 'word',
    title: 'Word',
    subtitle: '9 actividades · basado en Fundación TACAL',
    description:
      'Domina configuración de página, formato, estilos corporativos, tablas, limpieza con ¶ y memorándum oficial con revisión real de archivos .docx.',
    icon: FileText,
  },
];

export function HomeView({
  activities,
  completedLevels,
  unlockedLevels,
  totalAttempts,
  onSelectModule,
  onOpenProgress,
}: HomeViewProps) {
  const coreActivities = activities.filter((a) => !a.opcional);
  const totalLevels = coreActivities.length;
  const totalCompleted = coreActivities.filter((a) => completedLevels.includes(a.id)).length;
  const globalPct = totalLevels > 0 ? Math.round((totalCompleted / totalLevels) * 100) : 0;

  return (
    <main className="max-w-7xl mx-auto px-4 sm:px-6 py-10 sm:py-14 space-y-12">
      {/* Hero section */}
      <section className="max-w-3xl space-y-4">
        <p className="text-sm font-medium text-[#0F4C5C]">
          Curso Asistente Administrativo Contable · Chile
        </p>
        <h1 className="font-display text-3xl sm:text-4xl font-bold tracking-tight text-slate-900 text-balance leading-tight">
          Practica Contabilidad, Excel y Word con retroalimentación paso a paso
        </h1>
        <p className="text-base text-slate-600 leading-relaxed max-w-2xl">
          Resuelve casos reales del curso a tu ritmo. Nuestro tutor revisa tus cálculos, fórmulas y estructura, te indica dónde mejorar con pistas claras y desbloquea el siguiente nivel cuando logras el 100%.
        </p>
        <div className="pt-2 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-slate-500">
          <span className="tabular-nums">
            <strong className="font-semibold text-slate-900">{totalCompleted}</strong> de {totalLevels} niveles completados ({globalPct}%)
          </span>
          <span aria-hidden="true">·</span>
          <span className="tabular-nums">
            <strong className="font-semibold text-slate-900">{totalAttempts}</strong> revisiones registradas
          </span>
          {totalAttempts > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenProgress}
                className="text-[#0F4C5C] font-medium hover:underline cursor-pointer"
              >
                Ver mi historial
              </button>
            </>
          )}
        </div>
      </section>

      {/* Three Module Cards */}
      <section aria-label="Módulos de práctica" className="grid grid-cols-1 md:grid-cols-3 gap-6">
        {MODULE_META.map((mod) => {
          const modActs = coreActivities.filter((a) => a.modulo === mod.id);
          const doneCount = modActs.filter((a) => completedLevels.includes(a.id)).length;
          const unlockedCount = modActs.filter((a) => unlockedLevels.includes(a.id)).length;
          const pct = modActs.length > 0 ? Math.round((doneCount / modActs.length) * 100) : 0;
          const Icon = mod.icon;

          return (
            <div
              key={mod.id}
              className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between transition-colors hover:border-[#0F4C5C]/40"
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="w-11 h-11 rounded-lg bg-[#EDF5F7] text-[#0F4C5C] flex items-center justify-center shrink-0">
                    <Icon className="w-5 h-5" />
                  </div>
                  <span className="text-xs font-medium text-slate-500 tabular-nums">
                    {doneCount}/{modActs.length} niveles
                  </span>
                </div>

                <div className="space-y-1.5">
                  <h2 className="font-display text-xl font-bold text-slate-900">{mod.title}</h2>
                  <p className="text-xs font-medium text-[#0F4C5C]">{mod.subtitle}</p>
                  <p className="text-sm text-slate-600 leading-relaxed pt-1">{mod.description}</p>
                </div>
              </div>

              <div className="pt-6 mt-6 border-t border-slate-100 space-y-4">
                {/* Progress bar */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500">
                    <span>Progreso del módulo</span>
                    <span className="font-semibold text-slate-800 tabular-nums">{pct}%</span>
                  </div>
                  <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        pct === 100 ? 'bg-emerald-600' : 'bg-[#0F4C5C]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => onSelectModule(mod.id)}
                  className="w-full inline-flex items-center justify-between px-4 py-2.5 text-sm font-semibold text-white bg-[#0F4C5C] hover:bg-[#0B3744] rounded-lg transition-colors cursor-pointer"
                >
                  <span>
                    {doneCount === 0
                      ? 'Comenzar módulo'
                      : doneCount === modActs.length
                        ? 'Repasar módulo'
                        : `Continuar (Nivel ${Math.min(unlockedCount, modActs.length)})`}
                  </span>
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          );
        })}
      </section>

      {/* How it works strip */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 sm:p-8">
        <div className="flex items-center gap-2.5 text-slate-900 mb-5">
          <BookOpenCheck className="w-5 h-5 text-[#0F4C5C]" />
          <h2 className="font-display text-lg font-bold">Cómo funciona cada actividad</h2>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-6 text-sm">
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-900">1. Lee la teoría y resuelve</p>
            <p className="text-slate-600 leading-relaxed">
              Cada nivel explica el concepto clave y te entrega datos reales chilenos (CLP, IVA 19%, AFP y casos de oficina).
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-900">2. Revisa y recibe pistas</p>
            <p className="text-slate-600 leading-relaxed">
              Validamos tus resultados con precisión y el tutor te entrega pistas guiadas para que tú descubras y corrijas cada error.
            </p>
          </div>
          <div className="space-y-1.5">
            <p className="font-semibold text-slate-900">3. Logra 100% y avanza</p>
            <p className="text-slate-600 leading-relaxed">
              Al aprobar un nivel desbloqueas el siguiente. También puedes generar ejercicios nuevos ilimitados para seguir practicando.
            </p>
          </div>
        </div>
      </section>
    </main>
  );
}
