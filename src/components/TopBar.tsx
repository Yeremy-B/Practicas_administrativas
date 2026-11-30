import type { User } from 'firebase/auth';
import { LogIn, LogOut, Menu, X } from 'lucide-react';
import { useState } from 'react';
import type { ModuleId } from '../types';

export type NavDestination = 'inicio' | ModuleId | 'progreso';

interface TopBarProps {
  currentView: NavDestination;
  onNavigate: (dest: NavDestination) => void;
  user: User | null;
  authLoading: boolean;
  onSignIn: () => void;
  onSignOut: () => void;
}

export function TopBar({
  currentView,
  onNavigate,
  user,
  authLoading,
  onSignIn,
  onSignOut,
}: TopBarProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navItems: { id: NavDestination; label: string }[] = [
    { id: 'inicio', label: 'Inicio' },
    { id: 'contabilidad', label: 'Contabilidad' },
    { id: 'excel', label: 'Excel' },
    { id: 'word', label: 'Word' },
    { id: 'progreso', label: 'Mi progreso' },
  ];

  const handleNav = (id: NavDestination) => {
    onNavigate(id);
    setMobileMenuOpen(false);
  };

  return (
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-slate-200">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => handleNav('inicio')}
          className="font-display text-lg font-bold tracking-tight text-[#0F4C5C] hover:text-[#0B3744] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Práctica Administrativa
        </button>

        {/* Zone 2: Clean single-line text nav links */}
        <nav className="hidden md:flex items-center gap-6" aria-label="Navegación principal">
          {navItems.map((item) => {
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`py-1 text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer border-b-2 ${
                  active
                    ? 'text-[#0F4C5C] border-[#0F4C5C]'
                    : 'text-slate-600 border-transparent hover:text-slate-900 hover:border-slate-300'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary auth action (desktop) + mobile menu toggle */}
        <div className="flex items-center gap-2 shrink-0">
          {user ? (
            <button
              type="button"
              onClick={onSignOut}
              title={`Conectado como ${user.displayName || user.email || 'Estudiante'} — Cerrar sesión`}
              className="hidden sm:inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span className="max-w-[120px] truncate">{user.displayName?.split(' ')[0] || 'Mi cuenta'}</span>
              <LogOut className="w-3.5 h-3.5 text-slate-500" />
            </button>
          ) : (
            <button
              type="button"
              disabled={authLoading}
              onClick={onSignIn}
              className="hidden sm:inline-flex items-center gap-2 px-4 py-2 text-xs font-medium text-white bg-[#0F4C5C] hover:bg-[#0B3744] disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <LogIn className="w-3.5 h-3.5" />
              Iniciar sesión con Google
            </button>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen((v) => !v)}
            aria-label="Abrir menú"
            className="md:hidden inline-flex items-center justify-center w-10 h-10 rounded-lg text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 bg-white px-4 py-3 space-y-1">
          {navItems.map((item) => {
            const active = currentView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => handleNav(item.id)}
                className={`w-full text-left px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  active ? 'bg-[#EDF5F7] text-[#0F4C5C]' : 'text-slate-700 hover:bg-slate-50'
                }`}
              >
                {item.label}
              </button>
            );
          })}
          <div className="pt-2 border-t border-slate-100">
            {user ? (
              <button
                type="button"
                onClick={() => {
                  onSignOut();
                  setMobileMenuOpen(false);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-slate-700 bg-slate-100 rounded-lg cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                Cerrar sesión ({user.displayName?.split(' ')[0] || 'Cuenta'})
              </button>
            ) : (
              <button
                type="button"
                disabled={authLoading}
                onClick={() => {
                  onSignIn();
                  setMobileMenuOpen(false);
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium text-white bg-[#0F4C5C] rounded-lg cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                Iniciar sesión con Google
              </button>
            )}
          </div>
        </div>
      )}
    </header>
  );
}
