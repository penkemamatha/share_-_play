import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Gamepad2, Pause, Play, Plus, Users } from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { useTransferManager } from '../context/TransferManagerContext.tsx';
import { GameBoard } from '../components/games/GameBoard.tsx';
import { apiFetch } from '../services/api.ts';
import { formatBytes } from '../services/chunking.ts';
import type { GameRoomView, GameType } from '../types/shared.ts';

const GAME_CATALOG: Array<{
  type: GameType;
  title: string;
  description: string;
}> = [
  {
    type: 'tic_tac_toe',
    title: 'Tic-Tac-Toe',
    description: 'Fast 3x3 turn-based duel synchronized live over Socket.IO.',
  },
  {
    type: 'rock_paper_scissors',
    title: 'Rock Paper Scissors',
    description: 'Best-of-3 simultaneous hidden commitment rounds.',
  },
  {
    type: 'connect_four',
    title: 'Connect Four',
    description: 'Classic 7x6 strategy grid with four-in-a-row detection.',
  },
  {
    type: 'quiz',
    title: 'Multiplayer Quiz',
    description: '5-question head-to-head tech & networking trivia challenge.',
  },
];

export const GamesPage: React.FC = () => {
  const { user, settings, updateSettings } = useAuth();
  const {
    peerSession,
    transfers,
    activeGameRoom,
    createGameRoom,
    joinGameRoom,
    sendGameMove,
    requestRematch,
    pauseTransfer,
    resumeTransfer,
  } = useTransferManager();

  const navigate = useNavigate();
  const [rooms, setRooms] = useState<GameRoomView[]>([]);
  const [joinCode, setJoinCode] = useState('');
  const [creatingType, setCreatingType] = useState<GameType | null>(null);
  const [error, setError] = useState<string | null>(null);

  const activeTransfers = transfers.filter((t) =>
    ['transferring', 'paused', 'awaiting_acceptance'].includes(t.status)
  );
  const primaryTransfer = activeTransfers[0];
  const transferPct =
    primaryTransfer && primaryTransfer.fileSize > 0
      ? Math.min(100, Math.round((primaryTransfer.bytesTransferred / primaryTransfer.fileSize) * 100))
      : 0;

  const loadRooms = async () => {
    try {
      const data = await apiFetch<{ rooms: GameRoomView[] }>('/api/games/rooms');
      setRooms(data.rooms);
    } catch {
      // Ignore silent refresh failures
    }
  };

  useEffect(() => {
    void loadRooms();
  }, [activeGameRoom?.roomCode, activeGameRoom?.status]);

  const handleLaunchGame = async (gameType: GameType) => {
    setError(null);
    setCreatingType(gameType);
    try {
      await createGameRoom(gameType, Boolean(peerSession?.peerConnected));
      await loadRooms();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create game room.');
    } finally {
      setCreatingType(null);
    }
  };

  const blockedBySetting = !settings.gameWhileTransfer && activeTransfers.length > 0;

  return (
    <div className="space-y-6">
      {/* Simultaneous Transfer Progress Strip */}
      {primaryTransfer && (
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex-1 min-w-0 space-y-2">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                Transferring in background: {primaryTransfer.fileName}
              </span>
              <span className="font-mono tabular-nums text-blue-600 dark:text-cyan-400 shrink-0">
                {transferPct}% · {formatBytes(primaryTransfer.speedBytesPerSec)}/s
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 transition-all duration-200"
                style={{ width: `${transferPct}%` }}
              />
            </div>
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {primaryTransfer.status === 'transferring' ? (
              <button
                type="button"
                onClick={() => pauseTransfer(primaryTransfer.transferUuid)}
                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>Pause</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void resumeTransfer(primaryTransfer.transferUuid)}
                className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1"
              >
                <Play className="w-3.5 h-3.5" />
                <span>Resume</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => navigate('/transfers')}
              className="px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs font-medium"
            >
              Details
            </button>
          </div>
        </section>
      )}

      {blockedBySetting ? (
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-8 text-center space-y-3">
          <Gamepad2 className="w-8 h-8 mx-auto text-slate-400" />
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Gaming During Transfer is Paused by Your Preferences
          </h2>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            You disabled &ldquo;Game While Transfer&rdquo; in Gaming Settings. Enable it to play multiplayer matches while files stream concurrently.
          </p>
          <button
            type="button"
            onClick={() => void updateSettings({ gameWhileTransfer: true })}
            className="px-4 py-2 rounded-lg bg-indigo-600 text-white text-xs font-semibold"
          >
            Enable Game While Transfer
          </button>
        </section>
      ) : (
        <>
          {/* Active Game Arena */}
          {activeGameRoom && user && (
            <GameBoard
              room={activeGameRoom}
              currentUserId={user.id}
              onMove={(move) => sendGameMove(activeGameRoom.roomCode, move)}
              onRematch={() => requestRematch(activeGameRoom.roomCode)}
            />
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {/* Game Catalog */}
          <section className="space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
                  Multiplayer Lounge
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  {peerSession?.peerConnected
                    ? `Connected with ${peerSession.peerUser?.fullName} — new rooms automatically invite your transfer partner.`
                    : 'Create a game room or join an existing room code.'}
                </p>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="Room code (GM-XXXX)"
                  className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 font-mono text-xs uppercase w-40 focus:outline-none focus:ring-2 focus:ring-indigo-600"
                />
                <button
                  type="button"
                  onClick={() => joinCode.trim() && joinGameRoom(joinCode)}
                  className="px-3.5 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold"
                >
                  Join Room
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {GAME_CATALOG.map((g) => (
                <div
                  key={g.type}
                  className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col justify-between gap-4"
                >
                  <div>
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                      {g.title}
                    </h3>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {g.description}
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={creatingType === g.type}
                    onClick={() => void handleLaunchGame(g.type)}
                    className="w-full py-2 px-3 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>
                      {creatingType === g.type
                        ? 'Creating...'
                        : peerSession?.peerConnected
                          ? 'Create & Invite Peer'
                          : 'Create Room'}
                    </span>
                  </button>
                </div>
              ))}
            </div>
          </section>

          {/* Open Rooms */}
          {rooms.length > 0 && (
            <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
                <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                  Active &amp; Waiting Rooms
                </h3>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {rooms.slice(0, 8).map((rm) => (
                  <div key={rm.roomCode} className="py-2.5 flex items-center justify-between gap-4">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-slate-900 dark:text-white truncate capitalize">
                        {rm.gameType.replace(/_/g, ' ')} ·{' '}
                        <span className="font-mono text-xs">{rm.roomCode}</span>
                      </p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Host: {rm.hostName} · Status: {rm.status}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => joinGameRoom(rm.roomCode)}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
};
