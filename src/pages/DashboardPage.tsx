import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  ArrowRight,
  Download,
  Gamepad2,
  Send,
  Wifi,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTransferManager } from '../context/TransferManagerContext.tsx';
import { apiFetch } from '../services/api.ts';
import { formatBytes } from '../services/chunking.ts';

interface DashboardSummary {
  activeTransferCount: number;
  availableGamesCount: number;
  unreadNotificationsCount: number;
  recentGameResults: Array<{
    id: number;
    gameType: string;
    player1Score: number;
    player2Score: number;
    isDraw: boolean;
    playedAt: string;
  }>;
}

export const DashboardPage: React.FC = () => {
  const { user } = useAuth();
  const { transfers, peerSession, activeGameRoom, socketConnected } = useTransferManager();
  const navigate = useNavigate();

  const [summary, setSummary] = useState<DashboardSummary | null>(null);

  useEffect(() => {
    void apiFetch<DashboardSummary>('/api/dashboard/summary')
      .then(setSummary)
      .catch(() => {});
  }, [transfers.length, activeGameRoom?.status]);

  const activeTransfers = transfers.filter((t) =>
    ['transferring', 'paused', 'awaiting_acceptance'].includes(t.status)
  );
  const activeCount = Math.max(activeTransfers.length, summary?.activeTransferCount ?? 0);
  const gameRoomsCount = summary?.availableGamesCount ?? (activeGameRoom ? 1 : 0);

  return (
    <div className="space-y-6">
      {/* Welcome & Profile Banner */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-4 min-w-0">
          <img
            src="/src/assets/images/avatar_default_player_1797401812507.jpg"
            alt={user?.fullName ?? 'Profile'}
            referrerPolicy="no-referrer"
            className="w-14 h-14 rounded-xl object-cover shrink-0 bg-slate-200 dark:bg-slate-800"
          />
          <div className="min-w-0">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white truncate">
              Welcome back, {user?.fullName}
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400 truncate">
              {user?.email} · ID <span className="font-mono text-xs">{user?.uid}</span>
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex items-center gap-1.5">
            <Wifi className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
            <span>
              {peerSession?.peerConnected
                ? `Peer Connected (${peerSession.peerUser?.fullName ?? 'Partner'})`
                : socketConnected
                  ? 'Signaling Connected'
                  : 'Offline'}
            </span>
          </div>
          <span aria-hidden="true">·</span>
          <div className="flex items-center gap-1.5">
            <Gamepad2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
            <span>
              {activeGameRoom
                ? `${activeGameRoom.gameType.replace(/_/g, ' ')} (${activeGameRoom.status})`
                : 'Ready to Play'}
            </span>
          </div>
        </div>
      </section>

      {/* Primary Action Cards: Send & Receive */}
      <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <button
          type="button"
          onClick={() => navigate('/send')}
          className="text-left p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-blue-400 dark:hover:border-cyan-500 transition-colors group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="p-2.5 rounded-lg bg-blue-600/10 text-blue-600 dark:bg-blue-500/15 dark:text-cyan-400">
              <Send className="w-5 h-5" />
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-blue-600 dark:group-hover:text-cyan-400 transition-colors" />
          </div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Send Large Files
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Generate a sharing code and QR code, establish a direct WebRTC DataChannel, and stream chunked files up to 10 GB.
          </p>
        </button>

        <button
          type="button"
          onClick={() => navigate('/receive')}
          className="text-left p-6 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-indigo-400 dark:hover:border-indigo-500 transition-colors group"
        >
          <div className="flex items-center justify-between mb-3">
            <span className="p-2.5 rounded-lg bg-indigo-600/10 text-indigo-600 dark:bg-indigo-500/15 dark:text-indigo-400">
              <Download className="w-5 h-5" />
            </span>
            <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 dark:group-hover:text-indigo-400 transition-colors" />
          </div>
          <h3 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Receive File
          </h3>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Enter a sender&apos;s sharing code or scan a QR code to inspect incoming file metadata, accept, and verify integrity.
          </p>
        </button>
      </section>

      {/* Key Workspace Metrics */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Active Transfers</span>
            <Activity className="w-4 h-4 text-blue-600 dark:text-cyan-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {activeCount}
          </p>
          <button
            type="button"
            onClick={() => navigate('/transfers')}
            className="mt-2 text-xs font-medium text-blue-600 dark:text-cyan-400 hover:underline"
          >
            Monitor transfers
          </button>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Available Game Rooms</span>
            <Gamepad2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            {gameRoomsCount}
          </p>
          <button
            type="button"
            onClick={() => navigate('/games')}
            className="mt-2 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
          >
            Open multiplayer lounge
          </button>
        </div>

        <div className="p-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between text-xs font-medium text-slate-500 dark:text-slate-400">
            <span>Available Games</span>
            <span className="font-mono text-xs">4 Titles</span>
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-slate-900 dark:text-white">
            4
          </p>
          <p className="mt-2 text-xs text-slate-500 dark:text-slate-400 truncate">
            Tic-Tac-Toe · RPS · Connect Four · Quiz
          </p>
        </div>
      </section>

      {/* Active Transfers & Recent Activity */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent &amp; Active Transfers
            </h3>
            <button
              type="button"
              onClick={() => navigate('/transfers')}
              className="text-xs font-medium text-blue-600 dark:text-cyan-400 hover:underline"
            >
              View all
            </button>
          </div>

          {transfers.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                No file transfers yet. Send or receive a file to see live chunk progress here.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {transfers.slice(0, 5).map((t) => {
                const pct =
                  t.fileSize > 0
                    ? Math.min(100, Math.round((t.bytesTransferred / t.fileSize) * 100))
                    : 0;
                return (
                  <div key={t.transferUuid} className="py-3 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                        {t.fileName}
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                        {t.direction === 'send' ? 'Sending' : 'Receiving'} · {formatBytes(t.fileSize)} · {t.status}
                      </p>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                      {pct}%
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Recent Game Activity
            </h3>
            <button
              type="button"
              onClick={() => navigate('/games')}
              className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline"
            >
              Play now
            </button>
          </div>

          {!summary || summary.recentGameResults.length === 0 ? (
            <div className="py-8 text-center">
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Start a multiplayer match while your file transfers in the background.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {summary.recentGameResults.slice(0, 5).map((g) => (
                <div key={g.id} className="py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium capitalize text-slate-900 dark:text-white truncate">
                      {g.gameType.replace(/_/g, ' ')}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {g.isDraw ? 'Draw match' : 'Match completed'}
                    </p>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-slate-700 dark:text-slate-200">
                    {g.player1Score} - {g.player2Score}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
