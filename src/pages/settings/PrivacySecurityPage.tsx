import React, { useEffect, useState } from 'react';
import { MonitorSmartphone, ShieldCheck, Trash2 } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { DeviceRecord, SessionRecord } from '../../types/shared.ts';

export const PrivacySecurityPage: React.FC = () => {
  const { settings, updateSettings } = useAuth();
  const [devices, setDevices] = useState<DeviceRecord[]>([]);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [currentTokenId, setCurrentTokenId] = useState<string | null>(null);

  const loadSecurity = async () => {
    try {
      const data = await apiFetch<{
        devices: DeviceRecord[];
        sessions: SessionRecord[];
        currentTokenId: string | null;
      }>('/api/security/devices-sessions');
      setDevices(data.devices);
      setSessions(data.sessions);
      setCurrentTokenId(data.currentTokenId);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void loadSecurity();
  }, []);

  const handleRevokeSession = async (id: number) => {
    await apiFetch(`/api/security/sessions/${id}`, { method: 'DELETE' });
    setSessions((prev) => prev.filter((s) => s.id !== id));
  };

  const handleToggleDeviceTrust = async (device: DeviceRecord) => {
    const next = !device.isTrusted;
    await apiFetch(`/api/security/devices/${device.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ isTrusted: next }),
    });
    setDevices((prev) =>
      prev.map((d) => (d.id === device.id ? { ...d, isTrusted: next } : d))
    );
  };

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-6 py-2 divide-y divide-slate-100 dark:divide-slate-800">
        <div className="py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Require Explicit Acceptance Prompt
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Always ask before saving incoming WebRTC or relay files from connected peers.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.requirePinConfirmation}
            onClick={() =>
              void updateSettings({ requirePinConfirmation: !settings.requirePinConfirmation })
            }
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
              settings.requirePinConfirmation ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                settings.requirePinConfirmation ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        <div className="py-4 flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium text-slate-900 dark:text-white">
              Allow Secure Relay Fallback
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Use encrypted Socket.IO transport if direct WebRTC peer-to-peer NAT traversal is blocked.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={settings.allowRelayFallback}
            onClick={() =>
              void updateSettings({ allowRelayFallback: !settings.allowRelayFallback })
            }
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
              settings.allowRelayFallback ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                settings.allowRelayFallback ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
        <div className="flex items-center gap-2">
          <MonitorSmartphone className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Recognized Devices
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {devices.map((d) => (
            <div key={d.id} className="py-3 flex items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                  {d.deviceName}
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {d.platform} · {d.isTrusted ? 'Trusted device' : 'Restricted'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void handleToggleDeviceTrust(d)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium shrink-0"
              >
                {d.isTrusted ? 'Revoke Trust' : 'Trust Device'}
              </button>
            </div>
          ))}
        </div>
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-3">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            Active Sessions
          </h2>
        </div>
        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {sessions.map((s) => {
            const isCurrent = currentTokenId === s.tokenId;
            return (
              <div key={s.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {s.deviceName} {isCurrent ? '(Current session)' : ''}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                    Issued {new Date(s.createdAt).toLocaleDateString()}
                  </p>
                </div>
                {!isCurrent && (
                  <button
                    type="button"
                    onClick={() => void handleRevokeSession(s.id)}
                    className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30"
                    aria-label="Revoke session"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};
