import React from 'react';
import { Monitor, Moon, Sun } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';

export const AppearancePage: React.FC = () => {
  const { settings, updateSettings } = useAuth();

  const themes: Array<{ id: 'light' | 'dark' | 'system'; label: string; icon: React.ElementType }> = [
    { id: 'light', label: 'Light Mode', icon: Sun },
    { id: 'dark', label: 'Dark Mode', icon: Moon },
    { id: 'system', label: 'System Default', icon: Monitor },
  ];

  const accents: Array<{ id: 'blue' | 'purple' | 'cyan'; label: string; swatch: string }> = [
    { id: 'blue', label: 'Cobalt Blue', swatch: 'bg-blue-600' },
    { id: 'purple', label: 'Electric Indigo', swatch: 'bg-indigo-600' },
    { id: 'cyan', label: 'Cyan Pulse', swatch: 'bg-cyan-500' },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Interface Theme
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {themes.map((t) => {
            const Icon = t.icon;
            const active = settings.themeMode === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => void updateSettings({ themeMode: t.id })}
                className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-cyan-400'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <Icon className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0" />
                <span className="text-sm font-medium text-slate-900 dark:text-white">{t.label}</span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
          Accent Highlight
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {accents.map((a) => {
            const active = settings.accentColor === a.id;
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => void updateSettings({ accentColor: a.id })}
                className={`p-4 rounded-xl border text-left flex items-center gap-3 transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-cyan-400'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <span className={`w-4 h-4 rounded-full ${a.swatch} shrink-0`} />
                <span className="text-sm font-medium text-slate-900 dark:text-white">{a.label}</span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
