import React, { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { QRCodeSVG } from 'qrcode.react';
import {
  Check,
  Copy,
  FileText,
  Gamepad2,
  Pause,
  Play,
  QrCode,
  Send,
  UploadCloud,
} from 'lucide-react';
import { useTransferManager } from '../context/TransferManagerContext.tsx';
import { calculateTotalChunks, DEFAULT_CHUNK_SIZE, formatBytes } from '../services/chunking.ts';

const MAX_SIZE = 10 * 1024 * 1024 * 1024; // 10 GB

export const SendFilePage: React.FC = () => {
  const {
    peerSession,
    transfers,
    createSharingRoom,
    startFileTransfer,
    pauseTransfer,
    resumeTransfer,
  } = useTransferManager();

  const navigate = useNavigate();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creatingRoom, setCreatingRoom] = useState(false);
  const [startingTransfer, setStartingTransfer] = useState(false);
  const [copied, setCopied] = useState(false);
  const [activeTransferUuid, setActiveTransferUuid] = useState<string | null>(null);

  const handleFileSelect = (file: File | undefined | null) => {
    setError(null);
    if (!file) return;
    if (file.size <= 0) {
      setError('Selected file is empty (0 bytes). Please choose a valid file.');
      return;
    }
    if (file.size > MAX_SIZE) {
      setError('File exceeds the 10 GB maximum limit.');
      return;
    }
    setSelectedFile(file);
  };

  const handleCreateRoom = async () => {
    setError(null);
    setCreatingRoom(true);
    try {
      await createSharingRoom();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to generate sharing code.');
    } finally {
      setCreatingRoom(false);
    }
  };

  const handleCopyCode = () => {
    if (!peerSession?.sharingCode) return;
    void navigator.clipboard.writeText(peerSession.sharingCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  const handleStartTransfer = async () => {
    if (!selectedFile) {
      setError('Select a file first.');
      return;
    }
    setError(null);
    setStartingTransfer(true);
    try {
      const uuid = await startFileTransfer(selectedFile);
      setActiveTransferUuid(uuid);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start transfer.');
    } finally {
      setStartingTransfer(false);
    }
  };

  const currentTransfer = transfers.find((t) => t.transferUuid === activeTransferUuid);
  const pct =
    currentTransfer && currentTransfer.fileSize > 0
      ? Math.min(100, Math.round((currentTransfer.bytesTransferred / currentTransfer.fileSize) * 100))
      : 0;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Step 1: Select File */}
        <section className="lg:col-span-7 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              01. Choose File to Send
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Supports PDF, DOCX, PPTX, JPG, PNG, MP4, ZIP, TXT, and any other binary format up to 10 GB.
            </p>
          </div>

          <div
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              handleFileSelect(e.dataTransfer.files?.[0]);
            }}
            onClick={() => fileInputRef.current?.click()}
            className="cursor-pointer rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-cyan-400 p-8 text-center transition-colors bg-slate-50/70 dark:bg-slate-950/40"
          >
            <input
              ref={fileInputRef}
              type="file"
              className="hidden"
              onChange={(e) => handleFileSelect(e.target.files?.[0])}
            />
            <UploadCloud className="w-8 h-8 mx-auto text-blue-600 dark:text-cyan-400 mb-3" />
            <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
              Drop a file here or click to browse device storage
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Files are sliced into 64 KB indexed chunks directly in your browser
            </p>
          </div>

          {selectedFile && (
            <div className="p-4 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3 min-w-0">
                <FileText className="w-5 h-5 text-blue-600 dark:text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                    {selectedFile.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                    {formatBytes(selectedFile.size)} · {selectedFile.type || 'Binary file'} ·{' '}
                    {calculateTotalChunks(selectedFile.size, DEFAULT_CHUNK_SIZE)} chunks
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedFile(null)}
                className="text-xs font-medium text-slate-500 hover:text-red-600 shrink-0"
              >
                Clear
              </button>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              disabled={!selectedFile || !peerSession?.sharingCode || startingTransfer}
              onClick={handleStartTransfer}
              className="px-5 py-2.5 rounded-lg bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center gap-2 transition-colors"
            >
              <Send className="w-4 h-4" />
              <span>{startingTransfer ? 'Preparing chunks...' : 'Start Transfer'}</span>
            </button>

            <button
              type="button"
              onClick={() => navigate('/games')}
              className="px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 flex items-center gap-2"
            >
              <Gamepad2 className="w-4 h-4 text-indigo-600 dark:text-indigo-400" />
              <span>Play While Transferring</span>
            </button>
          </div>
        </section>

        {/* Step 2: Generate Sharing Code & QR */}
        <section className="lg:col-span-5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 space-y-5">
          <div>
            <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
              02. Peer Connection &amp; QR Code
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Share this room code with the receiver to negotiate WebRTC DataChannels.
            </p>
          </div>

          {!peerSession ? (
            <button
              type="button"
              onClick={handleCreateRoom}
              disabled={creatingRoom}
              className="w-full py-3 px-4 rounded-lg bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
            >
              <QrCode className="w-4 h-4" />
              <span>{creatingRoom ? 'Generating code...' : 'Generate Sharing Code & QR'}</span>
            </button>
          ) : (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col items-center gap-4">
                <div className="p-3 bg-white rounded-xl">
                  <QRCodeSVG
                    value={`${window.location.origin}/receive?code=${peerSession.sharingCode}`}
                    size={156}
                    level="M"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-2xl font-bold tracking-widest text-slate-900 dark:text-white">
                    {peerSession.sharingCode}
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                    aria-label="Copy sharing code"
                  >
                    {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <div className="text-xs text-slate-600 dark:text-slate-300 space-y-1">
                <p>
                  Receiver status:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {peerSession.peerConnected
                      ? `Connected to ${peerSession.peerUser?.fullName ?? 'Receiver'}`
                      : 'Waiting for receiver to enter code'}
                  </strong>
                </p>
                <p>
                  Channel mode:{' '}
                  <strong className="text-slate-900 dark:text-white">
                    {peerSession.dataChannelReady
                      ? 'WebRTC DataChannel (Direct P2P)'
                      : 'Socket.IO Relay Ready (Auto-upgrades to WebRTC)'}
                  </strong>
                </p>
              </div>
            </div>
          )}
        </section>
      </div>

      {/* Live Inline Transfer Preview */}
      {currentTransfer && (
        <section className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {currentTransfer.fileName}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {formatBytes(currentTransfer.bytesTransferred)} of {formatBytes(currentTransfer.fileSize)} ·{' '}
                {currentTransfer.status}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {currentTransfer.status === 'transferring' && (
                <button
                  type="button"
                  onClick={() => pauseTransfer(currentTransfer.transferUuid)}
                  className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium flex items-center gap-1.5"
                >
                  <Pause className="w-3.5 h-3.5" />
                  <span>Pause</span>
                </button>
              )}
              {currentTransfer.status === 'paused' && (
                <button
                  type="button"
                  onClick={() => resumeTransfer(currentTransfer.transferUuid)}
                  className="px-3 py-1.5 rounded-lg bg-blue-600 text-white text-xs font-medium flex items-center gap-1.5"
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
                Open Monitor
              </button>
            </div>
          </div>

          <div className="h-2.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 transition-all duration-200"
              style={{ width: `${pct}%` }}
            />
          </div>
        </section>
      )}
    </div>
  );
};
