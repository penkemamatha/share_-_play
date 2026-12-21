import React, { useEffect, useState } from 'react';
import { Bell, CheckCheck } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { apiFetch } from '../../services/api.ts';
import type { NotificationRecord } from '../../types/shared.ts';

export const NotificationsPage: React.FC = () => {
  const { settings, updateSettings } = useAuth();
  const [items, setItems] = useState<NotificationRecord[]>([]);

  const loadNotifications = async () => {
    try {
      const data = await apiFetch<{ notifications: NotificationRecord[] }>('/api/notifications');
      setItems(data.notifications);
    } catch {
      // Ignore
    }
  };

  useEffect(() => {
    void loadNotifications();
  }, []);

  const handleMarkAllRead = async () => {
    await apiFetch('/api/notifications/read-all', { method: 'PATCH' });
    setItems((prev) => prev.map((n) => ({ ...n, isRead: true })));
  };

  const toggles: Array<{
    key:
      | 'notifyFileReceived'
      | 'notifyTransferCompleted'
      | 'notifyTransferInterrupted'
      | 'notifyGameInvitation'
      | 'notifyGameResults';
    label: string;
  }> = [
    { key: 'notifyFileReceived', label: 'File Received Alerts' },
    { key: 'notifyTransferCompleted', label: 'Transfer Completed Alerts' },
    { key: 'notifyTransferInterrupted', label: 'Transfer Interrupted Alerts' },
    { key: 'notifyGameInvitation', label: 'Game Invitations' },
    { key: 'notifyGameResults', label: 'Game Match Results' },
  ];

  return (
    <div className="max-w-3xl space-y-6">
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 px-6 py-2 divide-y divide-slate-100 dark:divide-slate-800">
        {toggles.map((item) => (
          <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
            <span className="text-sm font-medium text-slate-900 dark:text-white">{item.label}</span>
            <button
              type="button"
              role="switch"
              aria-checked={settings[item.key]}
              onClick={() => void updateSettings({ [item.key]: !settings[item.key] })}
              className={`relative inline-flex h-6 w-11 shrink-0 rounded-full border-2 border-transparent transition-colors ${
                settings[item.key] ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition ${
                  settings[item.key] ? 'translate-x-5' : 'translate-x-0'
                }`}
              />
            </button>
          </div>
        ))}
      </section>

      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Bell className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Notification History
            </h2>
          </div>
          {items.some((i) => !i.isRead) && (
            <button
              type="button"
              onClick={handleMarkAllRead}
              className="text-xs font-medium text-blue-600 dark:text-cyan-400 flex items-center gap-1 hover:underline"
            >
              <CheckCheck className="w-3.5 h-3.5" />
              <span>Mark all read</span>
            </button>
          )}
        </div>

        {items.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400 py-4">
            No notifications yet. Activity alerts from transfers and multiplayer games appear here.
          </p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((n) => (
              <div key={n.id} className="py-3">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-sm font-medium text-slate-900 dark:text-white">{n.title}</p>
                  <span className="text-xs text-slate-400 font-mono">
                    {new Date(n.createdAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </span>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">{n.message}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
