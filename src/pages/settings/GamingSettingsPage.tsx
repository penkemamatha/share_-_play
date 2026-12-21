import React from 'react';
import { useAuth } from '../../context/AuthContext.tsx';
import type { TransferPriority } from '../../types/shared.ts';

export const GamingSettingsPage: React.FC = () => {
  const { settings, updateSettings } = useAuth();

  const toggleRow = (
    key: 'autoGameInvite' | 'gameWhileTransfer' | 'autoResumeTransfer' | 'showDualStatus',
    title: string,
    description: string
  ) => (
    <div className="py-4 flex items-center justify-between gap-4">
      <div>
        <p className="text-sm font-medium text-slate-900 dark:text-white">{title}</p>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={settings[key]}
        onClick={() => void updateSettings({ [key]: !settings[key] })}
        className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors ${
          settings[key] ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
        }`}
      >
        <span
          className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
            settings[key] ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  );

  const priorityOptions: Array<{ id: TransferPriority; label: string; detail: string }> = [
    {
      id: 'balanced',
      label: 'Balanced Bandwidth',
      detail: '2 ms pacing between chunk bursts so games remain responsive during fast transfers.',
    },
    {
      id: 'transfer_first',
      label: 'File Transfer Priority',
      detail: 'Maximizes WebRTC DataChannel throughput with minimal loop yielding.',
    },
    {
      id: 'gaming_first',
      label: 'Gaming Priority',
      detail: 'Throttles chunk cadence to 14 ms intervals to guarantee ultra-low Socket.IO game latency.',
    },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-6 py-2 divide-y divide-slate-100 dark:divide-slate-800">
        {toggleRow(
          'autoGameInvite',
          'Auto Game Invite',
          'Automatically invite the connected receiver to a Tic-Tac-Toe match when a file transfer starts.'
        )}
        {toggleRow(
          'gameWhileTransfer',
          'Game While Transfer',
          'Allow launching and playing multiplayer games while large files transfer in the background.'
        )}
        {toggleRow(
          'autoResumeTransfer',
          'Auto Resume Transfer',
          'Automatically request missing chunks from the last checkpoint when a temporary interruption recovers.'
        )}
        {toggleRow(
          'showDualStatus',
          'Game + Transfer Status Bar',
          'Display live file transfer progress alongside active multiplayer game status in the header.'
        )}
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
        <div>
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Transfer vs. Gaming Bandwidth Priority
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Controls how aggressively the background chunk loop yields network buffers to real-time game events.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2">
          {priorityOptions.map((opt) => {
            const active = settings.transferPriority === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => void updateSettings({ transferPriority: opt.id })}
                className={`text-left p-4 rounded-xl border transition-colors ${
                  active
                    ? 'border-blue-600 bg-blue-50/70 dark:bg-blue-950/30 dark:border-cyan-400'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{opt.label}</p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{opt.detail}</p>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
};
