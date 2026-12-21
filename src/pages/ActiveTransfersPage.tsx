import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Download,
  Gamepad2,
  Pause,
  Play,
  RotateCcw,
  Upload,
  X,
} from 'lucide-react';
import { useTransferManager } from '../context/TransferManagerContext.tsx';
import { formatBytes, formatEta } from '../services/chunking.ts';

export const ActiveTransfersPage: React.FC = () => {
  const {
    peerSession,
    transfers,
    activeGameRoom,
    pauseTransfer,
    resumeTransfer,
    cancelTransfer,
    retryTransfer,
    downloadCompletedTransfer,
  } = useTransferManager();

  const navigate = useNavigate();
  const [resumeTargetUuid, setResumeTargetUuid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const reselectRef = useRef<HTMLInputElement | null>(null);

  const primaryTransfer = transfers.find((t) =>
    ['transferring', 'paused', 'awaiting_acceptance'].includes(t.status)
  );
  const primaryPct =
    primaryTransfer && primaryTransfer.fileSize > 0
      ? Math.min(100, Math.round((primaryTransfer.bytesTransferred / primaryTransfer.fileSize) * 100))
      : 0;

  const handleResumeOrRetry = async (uuid: string, isRetry: boolean) => {
    setErrorMsg(null);
    try {
      if (isRetry) {
        await retryTransfer(uuid);
      } else {
        await resumeTransfer(uuid);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : '';
      if (msg.includes('re-select')) {
        setResumeTargetUuid(uuid);
        reselectRef.current?.click();
      } else {
        setErrorMsg(msg || 'Unable to resume transfer.');
      }
    }
  };

  return (
    <div className="space-y-6">
      <input
        ref={reselectRef}
        type="file"
        className="hidden"
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file && resumeTargetUuid) {
            try {
              await resumeTransfer(resumeTargetUuid, file);
            } catch (err) {
              setErrorMsg(err instanceof Error ? err.message : 'Unable to resume with selected file.');
            }
            setResumeTargetUuid(null);
          }
        }}
      />

      {/* Combined Simultaneous Status Overview */}
      <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
          <div>
            <span className="text-slate-500 dark:text-slate-400">File Transfer: </span>
            <strong className="font-semibold text-slate-900 dark:text-white tabular-nums">
              {primaryTransfer ? `${primaryPct}% Completed` : 'No active stream'}
            </strong>
          </div>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Gaming Status: </span>
            <strong className="font-semibold text-slate-900 dark:text-white capitalize">
              {activeGameRoom
                ? `${activeGameRoom.gameType.replace(/_/g, ' ')} – ${activeGameRoom.status}`
                : 'Idle'}
            </strong>
          </div>
          <span className="hidden sm:inline text-slate-300 dark:text-slate-700">|</span>
          <div>
            <span className="text-slate-500 dark:text-slate-400">Connection: </span>
            <strong className="font-semibold text-slate-900 dark:text-white">
              {peerSession?.dataChannelReady
                ? 'WebRTC Connected'
                : peerSession?.peerConnected
                  ? 'Relay Connected'
                  : 'Waiting for Peer'}
            </strong>
          </div>
        </div>

        <button
          type="button"
          onClick={() => navigate('/games')}
          className="px-4 py-2 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-semibold flex items-center gap-2 self-start md:self-auto shrink-0"
        >
          <Gamepad2 className="w-4 h-4" />
          <span>Open Games</span>
        </button>
      </section>

      {errorMsg && (
        <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
          {errorMsg}
        </div>
      )}

      {/* Transfers List */}
      {transfers.length === 0 ? (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-10 text-center space-y-3">
          <Upload className="w-8 h-8 mx-auto text-slate-400" />
          <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white">
            No Transfers Recorded
          </h3>
          <p className="text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Start sending or receiving a file. Transfers run globally in the background while you navigate across Games or Settings.
          </p>
          <div className="pt-2 flex justify-center gap-3">
            <button
              type="button"
              onClick={() => navigate('/send')}
              className="px-4 py-2 rounded-lg bg-blue-600 text-white text-xs font-semibold"
            >
              Send File
            </button>
            <button
              type="button"
              onClick={() => navigate('/receive')}
              className="px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium"
            >
              Receive File
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {transfers.map((t) => {
            const pct =
              t.fileSize > 0
                ? Math.min(100, Math.round((t.bytesTransferred / t.fileSize) * 100))
                : 0;
            const isTransferring = t.status === 'transferring';
            const isPaused = t.status === 'paused';
            const isInterrupted = t.status === 'interrupted';
            const isDone = t.status === 'completed';

            return (
              <article
                key={t.transferUuid}
                className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-semibold text-slate-900 dark:text-white truncate">
                      {t.fileName}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mt-0.5">
                      Sender: {t.senderName} · Receiver: {t.receiverName ?? 'Pending'} ·{' '}
                      {t.transportMode === 'webrtc' ? 'WebRTC DataChannel' : 'Secure Relay'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {isTransferring && (
                      <button
                        type="button"
                        onClick={() => pauseTransfer(t.transferUuid)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-1.5"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        <span>Pause</span>
                      </button>
                    )}
                    {isPaused && (
                      <button
                        type="button"
                        onClick={() => void handleResumeOrRetry(t.transferUuid, false)}
                        className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>Resume</span>
                      </button>
                    )}
                    {isInterrupted && (
                      <button
                        type="button"
                        onClick={() => void handleResumeOrRetry(t.transferUuid, true)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 flex items-center gap-1.5"
                      >
                        <RotateCcw className="w-3.5 h-3.5" />
                        <span>Retry</span>
                      </button>
                    )}
                    {!isDone && t.status !== 'cancelled' && t.status !== 'rejected' && (
                      <button
                        type="button"
                        onClick={() => void cancelTransfer(t.transferUuid)}
                        className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 flex items-center gap-1.5"
                      >
                        <X className="w-3.5 h-3.5" />
                        <span>Cancel</span>
                      </button>
                    )}
                    {isDone && t.direction === 'receive' && (
                      <button
                        type="button"
                        onClick={() => void downloadCompletedTransfer(t.transferUuid)}
                        className="px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold flex items-center gap-1.5"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Download File</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Progress Bar */}
                <div className="relative h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all duration-200 ${
                      isDone
                        ? 'bg-emerald-500'
                        : isInterrupted || t.status === 'cancelled'
                          ? 'bg-amber-500'
                          : 'bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500'
                    }`}
                    style={{ width: `${pct}%` }}
                  />
                  {isTransferring && (
                    <div className="absolute inset-0 w-1/3 bg-gradient-to-r from-transparent via-white/30 to-transparent animate-progress-shimmer" />
                  )}
                </div>

                {/* Metrics Grid */}
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 text-xs tabular-nums">
                  <div>
                    <span className="block text-slate-500 dark:text-slate-400">Progress</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {pct}% ({t.receivedChunksCount}/{t.totalChunks})
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500 dark:text-slate-400">Transferred</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {formatBytes(t.bytesTransferred)} / {formatBytes(t.fileSize)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500 dark:text-slate-400">Speed</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {isTransferring ? `${formatBytes(t.speedBytesPerSec)}/s` : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500 dark:text-slate-400">Remaining</span>
                    <span className="font-mono font-semibold text-slate-900 dark:text-white">
                      {isTransferring ? formatEta(t.etaSeconds) : '—'}
                    </span>
                  </div>
                  <div>
                    <span className="block text-slate-500 dark:text-slate-400">Status</span>
                    <span className="font-semibold capitalize text-slate-900 dark:text-white">
                      {t.status.replace(/_/g, ' ')}
                    </span>
                  </div>
                </div>

                {t.errorMessage && (
                  <p className="text-xs text-red-600 dark:text-red-400">{t.errorMessage}</p>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
};
