import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { io, type Socket } from 'socket.io-client';
import { useAuth } from './AuthContext.tsx';
import { apiFetch } from '../services/api.ts';
import {
  calculateTotalChunks,
  computeSha256Hex,
  decodeChunkFrame,
  DEFAULT_CHUNK_SIZE,
  encodeChunkFrame,
  getMissingChunkIndices,
  hashTransferUuid,
  readFileChunk,
  reassembleChunksInOrder,
} from '../services/chunking.ts';
import {
  getChunksForTransferIdb,
  loadAllTransfersIdb,
  saveChunkIdb,
  saveTransferMetadataIdb,
  type PersistedTransferRecord,
} from '../services/indexedDbStore.ts';
import type {
  GameInvitationView,
  GameRoomView,
  GameType,
  TransferStatus,
  TransferSummary,
} from '../types/shared.ts';

interface PeerSessionInfo {
  sharingCode: string;
  role: 'sender' | 'receiver';
  peerConnected: boolean;
  peerUser: { id: number; fullName: string; email?: string } | null;
  rtcState: RTCPeerConnectionState | 'idle' | 'relay_fallback';
  dataChannelReady: boolean;
  turnConfigured: boolean;
}

interface IncomingOffer {
  transferUuid: string;
  sharingCode: string;
  senderId: number;
  senderName: string;
  fileName: string;
  fileSize: number;
  mimeType: string;
  checksumSha256: string;
  chunkSize: number;
  totalChunks: number;
}

interface TransferManagerContextValue {
  socketConnected: boolean;
  peerSession: PeerSessionInfo | null;
  transfers: TransferSummary[];
  incomingOffers: IncomingOffer[];
  activeGameRoom: GameRoomView | null;
  gameInvitations: GameInvitationView[];
  downloadedUrls: Record<string, string>;
  createSharingRoom: () => Promise<string>;
  joinSharingRoom: (code: string) => Promise<{ senderName: string; code: string }>;
  leaveSharingRoom: () => void;
  startFileTransfer: (file: File) => Promise<string>;
  acceptIncomingTransfer: (transferUuid: string) => Promise<void>;
  rejectIncomingTransfer: (transferUuid: string) => Promise<void>;
  pauseTransfer: (transferUuid: string) => void;
  resumeTransfer: (transferUuid: string, reselectedFile?: File) => Promise<void>;
  cancelTransfer: (transferUuid: string) => Promise<void>;
  retryTransfer: (transferUuid: string, reselectedFile?: File) => Promise<void>;
  downloadCompletedTransfer: (transferUuid: string) => Promise<void>;
  createGameRoom: (gameType: GameType, invitePeer?: boolean) => Promise<GameRoomView>;
  joinGameRoom: (roomCode: string) => void;
  sendGameMove: (roomCode: string, move: Record<string, unknown>) => void;
  requestRematch: (roomCode: string) => void;
  respondToGameInvite: (inviteId: number, accept: boolean, roomCode: string) => Promise<void>;
  refreshTransfersFromServer: () => Promise<void>;
}

const TransferManagerContext = createContext<TransferManagerContextValue | null>(null);

const MAX_BUFFER_HIGH_WATERMARK = 1024 * 1024; // 1 MB DataChannel backpressure ceiling
const BUFFER_LOW_THRESHOLD = 256 * 1024;

export const TransferManagerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const { user, authToken, settings } = useAuth();
  const [socketConnected, setSocketConnected] = useState(false);
  const [peerSession, setPeerSession] = useState<PeerSessionInfo | null>(null);
  const [transfers, setTransfers] = useState<TransferSummary[]>([]);
  const [incomingOffers, setIncomingOffers] = useState<IncomingOffer[]>([]);
  const [activeGameRoom, setActiveGameRoom] = useState<GameRoomView | null>(null);
  const [gameInvitations, setGameInvitations] = useState<GameInvitationView[]>([]);
  const [downloadedUrls, setDownloadedUrls] = useState<Record<string, string>>({});

  // Persistent mutable refs that survive all React Router navigation changes
  const socketRef = useRef<Socket | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const dcRef = useRef<RTCDataChannel | null>(null);
  const iceConfigRef = useRef<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>({
    iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }],
    turnConfigured: false,
  });

  // In-memory File handles (for active sender sessions) & received chunks cache
  const senderFilesRef = useRef<Map<string, File>>(new Map());
  const transferPausedRef = useRef<Map<string, boolean>>(new Map());
  const transferCancelledRef = useRef<Map<string, boolean>>(new Map());
  const receivedChunksMapRef = useRef<Map<string, Set<number>>>(new Map());
  const chunkBufferCacheRef = useRef<Map<string, Map<number, ArrayBuffer>>>(new Map());
  const speedWindowRef = useRef<Map<string, { lastBytes: number; lastTime: number }>>(new Map());
  const chunkCheckpointQueueRef = useRef<
    Map<string, Array<{ index: number; byteLength: number }>>
  >(new Map());
  const peerSessionRef = useRef<PeerSessionInfo | null>(null);
  const settingsRef = useRef(settings);

  useEffect(() => {
    peerSessionRef.current = peerSession;
  }, [peerSession]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  const upsertTransferState = useCallback(
    (transferUuid: string, updater: (prev: TransferSummary | undefined) => TransferSummary) => {
      setTransfers((prevList) => {
        const idx = prevList.findIndex((t) => t.transferUuid === transferUuid);
        const updated = updater(idx >= 0 ? prevList[idx] : undefined);
        const receivedSet = receivedChunksMapRef.current.get(transferUuid);
        const persisted: PersistedTransferRecord = {
          ...updated,
          receivedIndices: receivedSet ? Array.from(receivedSet) : [],
        };
        void saveTransferMetadataIdb(persisted);
        if (idx >= 0) {
          const next = [...prevList];
          next[idx] = updated;
          return next;
        }
        return [updated, ...prevList];
      });
    },
    []
  );

  const flushChunkCheckpoints = useCallback(async (transferUuid: string) => {
    const queue = chunkCheckpointQueueRef.current.get(transferUuid);
    if (!queue || queue.length === 0) return;
    const batch = queue.splice(0, queue.length);
    try {
      await apiFetch(`/api/transfers/${transferUuid}/chunks`, {
        method: 'POST',
        body: JSON.stringify({ chunks: batch }),
      });
    } catch {
      // Re-queue if temporary network drop
      const current = chunkCheckpointQueueRef.current.get(transferUuid) ?? [];
      chunkCheckpointQueueRef.current.set(transferUuid, [...batch, ...current]);
    }
  }, []);

  const refreshTransfersFromServer = useCallback(async () => {
    if (!user) return;
    try {
      const [serverData, idbRows] = await Promise.all([
        apiFetch<{ transfers: TransferSummary[] }>('/api/transfers'),
        loadAllTransfersIdb(),
      ]);

      const idbMap = new Map(idbRows.map((r) => [r.transferUuid, r]));
      const merged: TransferSummary[] = serverData.transfers.map((st) => {
        const local = idbMap.get(st.transferUuid);
        if (local) {
          const set = new Set(local.receivedIndices || []);
          receivedChunksMapRef.current.set(st.transferUuid, set);
        }
        return {
          ...st,
          speedBytesPerSec: local?.speedBytesPerSec ?? 0,
          etaSeconds: local?.etaSeconds ?? null,
          connectionState: local?.connectionState ?? 'idle',
        };
      });

      // Keep any local-only transfers not yet merged
      for (const local of idbRows) {
        if (!merged.some((m) => m.transferUuid === local.transferUuid)) {
          merged.push(local);
        }
      }
      setTransfers(merged);
    } catch {
      const idbRows = await loadAllTransfersIdb();
      setTransfers(idbRows);
    }
  }, [user]);

  // Recover transfer metadata from IndexedDB + PostgreSQL on mount / auth
  useEffect(() => {
    if (!user) {
      setTransfers([]);
      setPeerSession(null);
      setActiveGameRoom(null);
      return;
    }
    void refreshTransfersFromServer();
    void apiFetch<{ iceServers: RTCIceServer[]; turnConfigured: boolean }>('/api/rtc/ice-servers')
      .then((res) => {
        iceConfigRef.current = res;
      })
      .catch(() => {});
  }, [user, refreshTransfersFromServer]);

  // Helper to close WebRTC peer connection cleanly
  const cleanupRtc = useCallback(() => {
    if (dcRef.current) {
      try {
        dcRef.current.close();
      } catch {
        // Ignore
      }
      dcRef.current = null;
    }
    if (pcRef.current) {
      try {
        pcRef.current.close();
      } catch {
        // Ignore
      }
      pcRef.current = null;
    }
  }, []);

  // Reassemble and verify completed file on receiver side
  const finalizeReceivedTransfer = useCallback(
    async (transfer: TransferSummary) => {
      try {
        let chunkMap = chunkBufferCacheRef.current.get(transfer.transferUuid);
        if (!chunkMap || chunkMap.size < transfer.totalChunks) {
          chunkMap = await getChunksForTransferIdb(transfer.transferUuid);
          chunkBufferCacheRef.current.set(transfer.transferUuid, chunkMap);
        }

        if (chunkMap.size < transfer.totalChunks) {
          return;
        }

        const blob = reassembleChunksInOrder(
          transfer.totalChunks,
          (idx) => chunkMap!.get(idx),
          transfer.mimeType || 'application/octet-stream'
        );

        // Verify SHA-256 integrity checksum when provided
        if (transfer.checksumSha256) {
          const actualHash = await computeSha256Hex(blob);
          if (actualHash !== transfer.checksumSha256) {
            upsertTransferState(transfer.transferUuid, (prev) => ({
              ...(prev || transfer),
              status: 'interrupted',
              errorMessage: 'Integrity verification failed (SHA-256 mismatch). Click Retry to recover.',
              updatedAt: new Date().toISOString(),
            }));
            return;
          }
        }

        const objectUrl = URL.createObjectURL(blob);
        setDownloadedUrls((prev) => ({ ...prev, [transfer.transferUuid]: objectUrl }));

        await flushChunkCheckpoints(transfer.transferUuid);
        await apiFetch(`/api/transfers/${transfer.transferUuid}`, {
          method: 'PATCH',
          body: JSON.stringify({
            status: 'completed',
            receivedChunksCount: transfer.totalChunks,
            bytesTransferred: transfer.fileSize,
          }),
        }).catch(() => {});

        upsertTransferState(transfer.transferUuid, (prev) => ({
          ...(prev || transfer),
          status: 'completed',
          receivedChunksCount: transfer.totalChunks,
          bytesTransferred: transfer.fileSize,
          speedBytesPerSec: 0,
          etaSeconds: 0,
          connectionState: 'connected',
          updatedAt: new Date().toISOString(),
        }));
      } catch (err) {
        console.error('Finalize transfer error:', err);
      }
    },
    [flushChunkCheckpoints, upsertTransferState]
  );

  // Handle incoming binary chunk from either WebRTC DataChannel OR Socket.IO relay fallback
  const handleIncomingChunk = useCallback(
    async (transferUuid: string, chunkIndex: number, payload: ArrayBuffer) => {
      const target = transfersRef.current.find((t) => t.transferUuid === transferUuid);
      if (!target) return;

      let receivedSet = receivedChunksMapRef.current.get(transferUuid);
      if (!receivedSet) {
        receivedSet = new Set<number>();
        receivedChunksMapRef.current.set(transferUuid, receivedSet);
      }
      if (receivedSet.has(chunkIndex)) {
        return; // Deduplicate already-received chunk
      }
      receivedSet.add(chunkIndex);

      let cache = chunkBufferCacheRef.current.get(transferUuid);
      if (!cache) {
        cache = new Map<number, ArrayBuffer>();
        chunkBufferCacheRef.current.set(transferUuid, cache);
      }
      cache.set(chunkIndex, payload);

      // Persist chunk to IndexedDB for reload resilience
      void saveChunkIdb(transferUuid, chunkIndex, payload);

      const queue = chunkCheckpointQueueRef.current.get(transferUuid) ?? [];
      queue.push({ index: chunkIndex, byteLength: payload.byteLength });
      chunkCheckpointQueueRef.current.set(transferUuid, queue);
      if (queue.length >= 16) {
        void flushChunkCheckpoints(transferUuid);
      }

      const now = Date.now();
      const bytesReceived = Math.min(
        target.fileSize,
        receivedSet.size * target.chunkSize
      );
      const win = speedWindowRef.current.get(transferUuid) ?? {
        lastBytes: 0,
        lastTime: now,
      };
      const elapsedSec = (now - win.lastTime) / 1000;
      let speed = target.speedBytesPerSec;
      if (elapsedSec >= 0.4) {
        speed = Math.max(0, (bytesReceived - win.lastBytes) / elapsedSec);
        speedWindowRef.current.set(transferUuid, { lastBytes: bytesReceived, lastTime: now });
      }
      const remaining = Math.max(0, target.fileSize - bytesReceived);
      const eta = speed > 0 ? remaining / speed : null;

      upsertTransferState(transferUuid, (prev) => ({
        ...(prev || target),
        receivedChunksCount: receivedSet!.size,
        bytesTransferred: bytesReceived,
        status: receivedSet!.size >= target.totalChunks ? 'completed' : 'transferring',
        speedBytesPerSec: speed,
        etaSeconds: eta,
        connectionState: peerSessionRef.current?.dataChannelReady ? 'connected' : 'relay',
        updatedAt: new Date().toISOString(),
      }));

      // Acknowledge progress back to sender every 8 chunks or at completion
      if (
        (receivedSet.size % 8 === 0 || receivedSet.size >= target.totalChunks) &&
        peerSessionRef.current?.sharingCode
      ) {
        socketRef.current?.emit('transfer:chunk-ack', {
          sharingCode: peerSessionRef.current.sharingCode,
          transferUuid,
          receivedCount: receivedSet.size,
          lastIndex: chunkIndex,
        });
      }

      if (receivedSet.size >= target.totalChunks) {
        await finalizeReceivedTransfer(target);
      }
    },
    [finalizeReceivedTransfer, flushChunkCheckpoints, upsertTransferState]
  );

  const transfersRef = useRef<TransferSummary[]>(transfers);
  useEffect(() => {
    transfersRef.current = transfers;
  }, [transfers]);

  const handleIncomingChunkRef = useRef(handleIncomingChunk);
  useEffect(() => {
    handleIncomingChunkRef.current = handleIncomingChunk;
  }, [handleIncomingChunk]);

  const setupDataChannelListeners = useCallback((dc: RTCDataChannel, sharingCode: string) => {
    dc.binaryType = 'arraybuffer';
    dc.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;

    dc.onopen = () => {
      setPeerSession((prev) =>
        prev
          ? { ...prev, dataChannelReady: true, rtcState: 'connected' }
          : null
      );
    };

    dc.onclose = () => {
      setPeerSession((prev) =>
        prev
          ? { ...prev, dataChannelReady: false }
          : null
      );
    };

    dc.onmessage = async (event) => {
      if (event.data instanceof ArrayBuffer) {
        try {
          const { chunkIndex, transferHash, payload } = decodeChunkFrame(event.data);
          const match = transfersRef.current.find(
            (t) => hashTransferUuid(t.transferUuid) === transferHash
          );
          if (match) {
            await handleIncomingChunkRef.current(match.transferUuid, chunkIndex, payload);
          }
        } catch (err) {
          console.error('DataChannel binary frame error:', err);
        }
      } else if (typeof event.data === 'string') {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === 'ping') {
            dc.send(JSON.stringify({ type: 'pong', sharingCode }));
          }
        } catch {
          // Ignore malformed control frame
        }
      }
    };
  }, []);

  const createPeerConnection = useCallback(
    (sharingCode: string, isInitiator: boolean) => {
      cleanupRtc();
      const pc = new RTCPeerConnection({
        iceServers: iceConfigRef.current.iceServers,
      });
      pcRef.current = pc;

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socketRef.current?.emit('webrtc:ice-candidate', {
            code: sharingCode,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        setPeerSession((prev) =>
          prev
            ? {
                ...prev,
                rtcState: st,
                dataChannelReady:
                  st === 'connected' ? prev.dataChannelReady : false,
              }
            : null
        );
        if (st === 'disconnected' || st === 'failed') {
          // Mark active transfers as interrupted if auto-resume needed
          setTransfers((list) =>
            list.map((t) =>
              t.status === 'transferring'
                ? {
                    ...t,
                    status: 'interrupted',
                    connectionState: 'reconnecting',
                    updatedAt: new Date().toISOString(),
                  }
                : t
            )
          );
        }
      };

      if (isInitiator) {
        const dc = pc.createDataChannel('share-play-file-channel', {
          ordered: true,
        });
        dcRef.current = dc;
        setupDataChannelListeners(dc, sharingCode);
      } else {
        pc.ondatachannel = (event) => {
          dcRef.current = event.channel;
          setupDataChannelListeners(event.channel, sharingCode);
        };
      }

      return pc;
    },
    [cleanupRtc, setupDataChannelListeners]
  );

  // Send chunks loop (with backpressure, bandwidth priority throttling, pause/cancel, and relay fallback)
  const runChunkSendLoop = useCallback(
    async (transferUuid: string, file: File, missingIndices: number[]) => {
      const transfer = transfersRef.current.find((t) => t.transferUuid === transferUuid);
      if (!transfer) return;

      transferPausedRef.current.set(transferUuid, false);
      transferCancelledRef.current.set(transferUuid, false);

      let sentCount = transfer.totalChunks - missingIndices.length;
      let lastSpeedUpdate = Date.now();
      let lastBytes = sentCount * transfer.chunkSize;

      upsertTransferState(transferUuid, (prev) => ({
        ...(prev || transfer),
        status: 'transferring',
        connectionState: dcRef.current?.readyState === 'open' ? 'connected' : 'relay',
        updatedAt: new Date().toISOString(),
      }));

      for (const idx of missingIndices) {
        if (transferCancelledRef.current.get(transferUuid)) {
          return;
        }

        // Wait cleanly while paused
        while (transferPausedRef.current.get(transferUuid)) {
          if (transferCancelledRef.current.get(transferUuid)) return;
          await new Promise((r) => setTimeout(r, 150));
        }

        const slice = await readFileChunk(file, idx, transfer.chunkSize);
        const dc = dcRef.current;

        if (dc && dc.readyState === 'open') {
          // DataChannel backpressure control
          if (dc.bufferedAmount > MAX_BUFFER_HIGH_WATERMARK) {
            await new Promise<void>((resolve) => {
              const onLow = () => {
                dc.removeEventListener('bufferedamountlow', onLow);
                resolve();
              };
              dc.addEventListener('bufferedamountlow', onLow);
              setTimeout(() => {
                dc.removeEventListener('bufferedamountlow', onLow);
                resolve();
              }, 300);
            });
          }
          const frame = encodeChunkFrame(transferUuid, idx, slice.buffer);
          dc.send(frame);
        } else if (settingsRef.current.allowRelayFallback && peerSessionRef.current?.sharingCode) {
          // Secure Socket.IO binary relay fallback when direct P2P is blocked by NAT
          socketRef.current?.emit('transfer:relay-chunk', {
            sharingCode: peerSessionRef.current.sharingCode,
            transferUuid,
            index: idx,
            totalChunks: transfer.totalChunks,
            checksum: '',
            data: slice.buffer,
          });
        } else {
          upsertTransferState(transferUuid, (prev) => ({
            ...(prev || transfer),
            status: 'interrupted',
            errorMessage: 'Peer connection lost and relay fallback is disabled.',
            updatedAt: new Date().toISOString(),
          }));
          return;
        }

        sentCount += 1;
        const bytesTransferred = Math.min(file.size, sentCount * transfer.chunkSize);
        const now = Date.now();
        const elapsed = (now - lastSpeedUpdate) / 1000;
        let speed = transfer.speedBytesPerSec;
        if (elapsed >= 0.4) {
          speed = Math.max(0, (bytesTransferred - lastBytes) / elapsed);
          lastSpeedUpdate = now;
          lastBytes = bytesTransferred;
        }
        const remaining = Math.max(0, file.size - bytesTransferred);
        const eta = speed > 0 ? remaining / speed : null;

        upsertTransferState(transferUuid, (prev) => ({
          ...(prev || transfer),
          receivedChunksCount: sentCount,
          bytesTransferred,
          speedBytesPerSec: speed,
          etaSeconds: eta,
          status: sentCount >= transfer.totalChunks ? 'completed' : 'transferring',
          transportMode: dc?.readyState === 'open' ? 'webrtc' : 'relay_fallback',
          connectionState: dc?.readyState === 'open' ? 'connected' : 'relay',
          updatedAt: new Date().toISOString(),
        }));

        // Bandwidth pacing for simultaneous Game While Transfer
        const priority = settingsRef.current.transferPriority;
        if (priority === 'gaming_first') {
          await new Promise((r) => setTimeout(r, 14));
        } else if (priority === 'balanced') {
          await new Promise((r) => setTimeout(r, 2));
        } else if (idx % 12 === 0) {
          await new Promise((r) => setTimeout(r, 0));
        }
      }

      await apiFetch(`/api/transfers/${transferUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: 'completed',
          receivedChunksCount: transfer.totalChunks,
          bytesTransferred: file.size,
        }),
      }).catch(() => {});
    },
    [upsertTransferState]
  );

  const runChunkSendLoopRef = useRef(runChunkSendLoop);
  useEffect(() => {
    runChunkSendLoopRef.current = runChunkSendLoop;
  }, [runChunkSendLoop]);

  // Persistent Socket.IO connection tied to authenticated user session
  useEffect(() => {
    if (!user) {
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
      setSocketConnected(false);
      return;
    }

    const socket = io({
      auth: authToken ? { token: authToken } : undefined,
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnection: true,
      reconnectionAttempts: 12,
      reconnectionDelay: 1000,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setSocketConnected(true);
      if (peerSessionRef.current?.sharingCode) {
        socket.emit('room:join', { code: peerSessionRef.current.sharingCode });
      }
    });

    socket.on('disconnect', () => {
      setSocketConnected(false);
    });

    socket.on(
      'room:joined',
      async (data: {
        code: string;
        role: 'sender' | 'receiver';
        peers: Array<{ id: number; fullName: string; email?: string }>;
      }) => {
        const peer = data.peers[0] || null;
        setPeerSession({
          sharingCode: data.code,
          role: data.role,
          peerConnected: Boolean(peer),
          peerUser: peer,
          rtcState: peer ? 'connecting' : 'idle',
          dataChannelReady: false,
          turnConfigured: iceConfigRef.current.turnConfigured,
        });

        if (peer && data.role === 'sender') {
          const pc = createPeerConnection(data.code, true);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', { code: data.code, sdp: offer });
        }
      }
    );

    socket.on(
      'room:peer-joined',
      async (data: {
        code: string;
        peer: { id: number; fullName: string; email?: string };
      }) => {
        setPeerSession((prev) =>
          prev
            ? {
                ...prev,
                peerConnected: true,
                peerUser: data.peer,
                rtcState: 'connecting',
              }
            : null
        );
        if (peerSessionRef.current?.role === 'sender') {
          const pc = createPeerConnection(data.code, true);
          const offer = await pc.createOffer();
          await pc.setLocalDescription(offer);
          socket.emit('webrtc:offer', { code: data.code, sdp: offer });
        }
      }
    );

    socket.on('room:peer-left', () => {
      setPeerSession((prev) =>
        prev
          ? {
              ...prev,
              peerConnected: false,
              peerUser: null,
              dataChannelReady: false,
              rtcState: 'disconnected',
            }
          : null
      );
    });

    socket.on(
      'webrtc:offer',
      async (data: { code: string; sdp: RTCSessionDescriptionInit }) => {
        const pc = createPeerConnection(data.code, false);
        await pc.setRemoteDescription(new RTCSessionDescription(data.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        socket.emit('webrtc:answer', { code: data.code, sdp: answer });
      }
    );

    socket.on(
      'webrtc:answer',
      async (data: { code: string; sdp: RTCSessionDescriptionInit }) => {
        if (pcRef.current && pcRef.current.signalingState !== 'stable') {
          await pcRef.current.setRemoteDescription(new RTCSessionDescription(data.sdp));
        }
      }
    );

    socket.on(
      'webrtc:ice-candidate',
      async (data: { code: string; candidate: RTCIceCandidateInit }) => {
        if (pcRef.current && data.candidate) {
          try {
            await pcRef.current.addIceCandidate(new RTCIceCandidate(data.candidate));
          } catch {
            // Ignore stale ICE candidate
          }
        }
      }
    );

    socket.on('transfer:offer-metadata', (offer: IncomingOffer) => {
      setIncomingOffers((prev) => {
        if (prev.some((o) => o.transferUuid === offer.transferUuid)) return prev;
        return [offer, ...prev];
      });
    });

    socket.on(
      'transfer:accepted',
      async (data: {
        transferUuid: string;
        receiverId: number;
        receiverName: string;
        resumeFromIndices?: number[];
      }) => {
        const file = senderFilesRef.current.get(data.transferUuid);
        const existing = transfersRef.current.find(
          (t) => t.transferUuid === data.transferUuid
        );
        if (!existing) return;

        upsertTransferState(data.transferUuid, (prev) => ({
          ...(prev || existing),
          receiverId: data.receiverId,
          receiverName: data.receiverName,
          status: 'transferring',
          updatedAt: new Date().toISOString(),
        }));

        if (file) {
          const missing = getMissingChunkIndices(
            existing.totalChunks,
            data.resumeFromIndices || []
          );
          await runChunkSendLoopRef.current(data.transferUuid, file, missing);
        }
      }
    );

    socket.on('transfer:rejected', (data: { transferUuid: string; receiverName: string }) => {
      upsertTransferState(data.transferUuid, (prev) =>
        prev
          ? {
              ...prev,
              status: 'rejected',
              errorMessage: `${data.receiverName} declined the incoming file.`,
              updatedAt: new Date().toISOString(),
            }
          : ({
              transferUuid: data.transferUuid,
              sharingCode: '',
              senderId: user.id,
              senderName: user.fullName,
              receiverId: null,
              receiverName: data.receiverName,
              direction: 'send',
              fileName: 'File',
              fileSize: 0,
              mimeType: 'application/octet-stream',
              checksumSha256: '',
              chunkSize: DEFAULT_CHUNK_SIZE,
              totalChunks: 0,
              receivedChunksCount: 0,
              bytesTransferred: 0,
              status: 'rejected',
              transportMode: 'webrtc',
              speedBytesPerSec: 0,
              etaSeconds: null,
              connectionState: 'connected',
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            } as TransferSummary)
      );
    });

    socket.on(
      'transfer:control',
      (data: { transferUuid: string; action: string }) => {
        if (data.action === 'pause') {
          transferPausedRef.current.set(data.transferUuid, true);
          upsertTransferState(data.transferUuid, (prev) =>
            prev ? { ...prev, status: 'paused', speedBytesPerSec: 0 } : prev!
          );
        } else if (data.action === 'resume') {
          transferPausedRef.current.set(data.transferUuid, false);
          upsertTransferState(data.transferUuid, (prev) =>
            prev ? { ...prev, status: 'transferring' } : prev!
          );
        } else if (data.action === 'cancel') {
          transferCancelledRef.current.set(data.transferUuid, true);
          upsertTransferState(data.transferUuid, (prev) =>
            prev ? { ...prev, status: 'cancelled', speedBytesPerSec: 0 } : prev!
          );
        }
      }
    );

    socket.on(
      'transfer:relay-chunk',
      async (payload: {
        transferUuid: string;
        index: number;
        data: ArrayBuffer;
      }) => {
        const buffer =
          payload.data instanceof ArrayBuffer
            ? payload.data
            : new Uint8Array(payload.data as ArrayLike<number>).buffer;
        await handleIncomingChunkRef.current(payload.transferUuid, payload.index, buffer);
      }
    );

    socket.on(
      'transfer:chunk-ack',
      (payload: { transferUuid: string; receivedCount: number }) => {
        upsertTransferState(payload.transferUuid, (prev) => {
          if (!prev) return prev!;
          const bytes = Math.min(prev.fileSize, payload.receivedCount * prev.chunkSize);
          return {
            ...prev,
            receivedChunksCount: Math.max(prev.receivedChunksCount, payload.receivedCount),
            bytesTransferred: Math.max(prev.bytesTransferred, bytes),
            updatedAt: new Date().toISOString(),
          };
        });
      }
    );

    socket.on('game:state', (roomView: GameRoomView) => {
      setActiveGameRoom(roomView);
    });

    socket.on('game:invitation', (inv: Omit<GameInvitationView, 'id' | 'status' | 'createdAt'>) => {
      setGameInvitations((prev) => [
        {
          id: Date.now(),
          roomCode: inv.roomCode,
          gameType: inv.gameType,
          fromUserId: inv.fromUserId,
          fromUserName: inv.fromUserName,
          toUserId: user.id,
          sharingRoomCode: inv.sharingRoomCode,
          status: 'pending',
          createdAt: new Date().toISOString(),
        },
        ...prev,
      ]);
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
      cleanupRtc();
    };
  }, [user, authToken, cleanupRtc, createPeerConnection, upsertTransferState]);

  const createSharingRoom = useCallback(async (): Promise<string> => {
    const res = await apiFetch<{ room: { code: string } }>('/api/rooms/create', {
      method: 'POST',
    });
    const code = res.room.code;
    setPeerSession({
      sharingCode: code,
      role: 'sender',
      peerConnected: false,
      peerUser: null,
      rtcState: 'idle',
      dataChannelReady: false,
      turnConfigured: iceConfigRef.current.turnConfigured,
    });
    socketRef.current?.emit('room:join', { code });
    return code;
  }, []);

  const joinSharingRoom = useCallback(async (rawCode: string) => {
    const res = await apiFetch<{
      room: { code: string; senderId: number; senderName: string; senderEmail?: string };
    }>('/api/rooms/join', {
      method: 'POST',
      body: JSON.stringify({ code: rawCode.trim().toUpperCase() }),
    });
    const code = res.room.code;
    setPeerSession({
      sharingCode: code,
      role: 'receiver',
      peerConnected: true,
      peerUser: {
        id: res.room.senderId,
        fullName: res.room.senderName,
        email: res.room.senderEmail,
      },
      rtcState: 'connecting',
      dataChannelReady: false,
      turnConfigured: iceConfigRef.current.turnConfigured,
    });
    socketRef.current?.emit('room:join', { code });
    return { senderName: res.room.senderName, code };
  }, []);

  const leaveSharingRoom = useCallback(() => {
    if (peerSessionRef.current?.sharingCode) {
      socketRef.current?.emit('room:leave', { code: peerSessionRef.current.sharingCode });
    }
    cleanupRtc();
    setPeerSession(null);
  }, [cleanupRtc]);

  const startFileTransfer = useCallback(
    async (file: File): Promise<string> => {
      if (!user) throw new Error('You must be signed in to send files.');
      const session = peerSessionRef.current;
      if (!session) throw new Error('Generate a sharing code and connect with a receiver first.');

      const transferUuid = crypto.randomUUID();
      const chunkSize = DEFAULT_CHUNK_SIZE;
      const totalChunks = calculateTotalChunks(file.size, chunkSize);

      // Compute SHA-256 for files <= 250 MB upfront; larger multi-GB files compute streaming/incremental verification
      let checksumSha256 = '';
      if (file.size <= 250 * 1024 * 1024) {
        checksumSha256 = await computeSha256Hex(file);
      }

      senderFilesRef.current.set(transferUuid, file);

      const summary: TransferSummary = {
        transferUuid,
        sharingCode: session.sharingCode,
        senderId: user.id,
        senderName: user.fullName,
        receiverId: session.peerUser?.id ?? null,
        receiverName: session.peerUser?.fullName ?? null,
        direction: 'send',
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        checksumSha256,
        chunkSize,
        totalChunks,
        receivedChunksCount: 0,
        bytesTransferred: 0,
        status: 'awaiting_acceptance',
        transportMode: session.dataChannelReady ? 'webrtc' : 'relay_fallback',
        speedBytesPerSec: 0,
        etaSeconds: null,
        connectionState: session.dataChannelReady ? 'connected' : 'relay',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      upsertTransferState(transferUuid, () => summary);

      await apiFetch('/api/transfers', {
        method: 'POST',
        body: JSON.stringify({
          transferUuid,
          sharingCode: session.sharingCode,
          fileName: file.name,
          fileSize: file.size,
          mimeType: file.type || 'application/octet-stream',
          checksumSha256,
          chunkSize,
          totalChunks,
          transportMode: summary.transportMode,
        }),
      });

      socketRef.current?.emit('transfer:offer-metadata', {
        transferUuid,
        sharingCode: session.sharingCode,
        fileName: file.name,
        fileSize: file.size,
        mimeType: file.type || 'application/octet-stream',
        checksumSha256,
        chunkSize,
        totalChunks,
      });

      // Auto-invite receiver to game if configured
      if (settingsRef.current.autoGameInvite && session.peerConnected) {
        try {
          const gm = await apiFetch<{ room: GameRoomView }>('/api/games/rooms', {
            method: 'POST',
            body: JSON.stringify({
              gameType: 'tic_tac_toe',
              sharingRoomCode: session.sharingCode,
            }),
          });
          setActiveGameRoom(gm.room);
          socketRef.current?.emit('game:join', { roomCode: gm.room.roomCode });
          socketRef.current?.emit('game:invite', {
            sharingCode: session.sharingCode,
            roomCode: gm.room.roomCode,
            gameType: 'tic_tac_toe',
          });
        } catch {
          // Non-blocking
        }
      }

      return transferUuid;
    },
    [user, upsertTransferState]
  );

  const acceptIncomingTransfer = useCallback(
    async (transferUuid: string) => {
      if (!user) return;
      const offer = incomingOffers.find((o) => o.transferUuid === transferUuid);
      if (!offer) return;

      setIncomingOffers((prev) => prev.filter((o) => o.transferUuid !== transferUuid));

      // Check existing IndexedDB chunks for seamless resumability!
      const existingChunks = await getChunksForTransferIdb(transferUuid);
      const existingIndices = Array.from(existingChunks.keys());
      receivedChunksMapRef.current.set(transferUuid, new Set(existingIndices));
      chunkBufferCacheRef.current.set(transferUuid, existingChunks);

      const summary: TransferSummary = {
        transferUuid: offer.transferUuid,
        sharingCode: offer.sharingCode,
        senderId: offer.senderId,
        senderName: offer.senderName,
        receiverId: user.id,
        receiverName: user.fullName,
        direction: 'receive',
        fileName: offer.fileName,
        fileSize: offer.fileSize,
        mimeType: offer.mimeType,
        checksumSha256: offer.checksumSha256,
        chunkSize: offer.chunkSize,
        totalChunks: offer.totalChunks,
        receivedChunksCount: existingIndices.length,
        bytesTransferred: Math.min(offer.fileSize, existingIndices.length * offer.chunkSize),
        status: 'transferring',
        transportMode: peerSessionRef.current?.dataChannelReady ? 'webrtc' : 'relay_fallback',
        speedBytesPerSec: 0,
        etaSeconds: null,
        connectionState: peerSessionRef.current?.dataChannelReady ? 'connected' : 'relay',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      upsertTransferState(transferUuid, () => summary);

      await apiFetch(`/api/transfers/${transferUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'transferring' }),
      }).catch(() => {});

      socketRef.current?.emit('transfer:accept', {
        sharingCode: offer.sharingCode,
        transferUuid,
        resumeFromIndices: existingIndices,
      });
    },
    [incomingOffers, user, upsertTransferState]
  );

  const rejectIncomingTransfer = useCallback(
    async (transferUuid: string) => {
      const offer = incomingOffers.find((o) => o.transferUuid === transferUuid);
      setIncomingOffers((prev) => prev.filter((o) => o.transferUuid !== transferUuid));
      if (!offer) return;
      await apiFetch(`/api/transfers/${transferUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected' }),
      }).catch(() => {});
      socketRef.current?.emit('transfer:reject', {
        sharingCode: offer.sharingCode,
        transferUuid,
      });
    },
    [incomingOffers]
  );

  const pauseTransfer = useCallback(
    (transferUuid: string) => {
      transferPausedRef.current.set(transferUuid, true);
      const t = transfersRef.current.find((x) => x.transferUuid === transferUuid);
      if (!t) return;
      upsertTransferState(transferUuid, (prev) =>
        prev ? { ...prev, status: 'paused', speedBytesPerSec: 0 } : prev!
      );
      if (t.sharingCode) {
        socketRef.current?.emit('transfer:control', {
          sharingCode: t.sharingCode,
          transferUuid,
          action: 'pause',
        });
      }
      void apiFetch(`/api/transfers/${transferUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'paused' }),
      }).catch(() => {});
    },
    [upsertTransferState]
  );

  const resumeTransfer = useCallback(
    async (transferUuid: string, reselectedFile?: File) => {
      const t = transfersRef.current.find((x) => x.transferUuid === transferUuid);
      if (!t) return;

      if (reselectedFile) {
        senderFilesRef.current.set(transferUuid, reselectedFile);
      }

      transferPausedRef.current.set(transferUuid, false);

      if (t.direction === 'send') {
        const file = senderFilesRef.current.get(transferUuid);
        if (!file) {
          throw new Error('Please re-select the original file to resume sending after reload.');
        }

        // Fetch verified received chunk indices from server so we never retransmit received chunks
        let receivedIndices: number[] = [];
        try {
          const detail = await apiFetch<{ receivedIndices: number[] }>(
            `/api/transfers/${transferUuid}`
          );
          receivedIndices = detail.receivedIndices || [];
        } catch {
          const set = receivedChunksMapRef.current.get(transferUuid);
          receivedIndices = set ? Array.from(set) : [];
        }

        const missing = getMissingChunkIndices(t.totalChunks, receivedIndices);
        if (t.sharingCode) {
          socketRef.current?.emit('transfer:control', {
            sharingCode: t.sharingCode,
            transferUuid,
            action: 'resume',
          });
        }
        await runChunkSendLoop(transferUuid, file, missing);
      } else {
        // Receiver asks sender to resume from its IndexedDB checkpoint
        const chunks = await getChunksForTransferIdb(transferUuid);
        const indices = Array.from(chunks.keys());
        receivedChunksMapRef.current.set(transferUuid, new Set(indices));
        chunkBufferCacheRef.current.set(transferUuid, chunks);

        upsertTransferState(transferUuid, (prev) =>
          prev ? { ...prev, status: 'transferring' } : prev!
        );
        if (t.sharingCode) {
          socketRef.current?.emit('transfer:accept', {
            sharingCode: t.sharingCode,
            transferUuid,
            resumeFromIndices: indices,
          });
        }
      }
    },
    [runChunkSendLoop, upsertTransferState]
  );

  const cancelTransfer = useCallback(
    async (transferUuid: string) => {
      transferCancelledRef.current.set(transferUuid, true);
      const t = transfersRef.current.find((x) => x.transferUuid === transferUuid);
      upsertTransferState(transferUuid, (prev) =>
        prev ? { ...prev, status: 'cancelled', speedBytesPerSec: 0 } : prev!
      );
      if (t?.sharingCode) {
        socketRef.current?.emit('transfer:control', {
          sharingCode: t.sharingCode,
          transferUuid,
          action: 'cancel',
        });
      }
      await apiFetch(`/api/transfers/${transferUuid}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'cancelled' }),
      }).catch(() => {});
    },
    [upsertTransferState]
  );

  const retryTransfer = useCallback(
    async (transferUuid: string, reselectedFile?: File) => {
      await resumeTransfer(transferUuid, reselectedFile);
    },
    [resumeTransfer]
  );

  const downloadCompletedTransfer = useCallback(
    async (transferUuid: string) => {
      const t = transfersRef.current.find((x) => x.transferUuid === transferUuid);
      if (!t) return;

      let url = downloadedUrls[transferUuid];
      if (!url) {
        const chunkMap = await getChunksForTransferIdb(transferUuid);
        if (chunkMap.size >= t.totalChunks && t.totalChunks > 0) {
          const blob = reassembleChunksInOrder(
            t.totalChunks,
            (idx) => chunkMap.get(idx),
            t.mimeType
          );
          url = URL.createObjectURL(blob);
          setDownloadedUrls((prev) => ({ ...prev, [transferUuid]: url }));
        }
      }
      if (!url) return;

      const a = document.createElement('a');
      a.href = url;
      a.download = t.fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
    },
    [downloadedUrls]
  );

  // --- MULTIPLAYER GAMING CONTROLS ---

  const createGameRoom = useCallback(
    async (gameType: GameType, invitePeer = true): Promise<GameRoomView> => {
      const sharingCode = peerSessionRef.current?.sharingCode;
      const res = await apiFetch<{ room: GameRoomView }>('/api/games/rooms', {
        method: 'POST',
        body: JSON.stringify({
          gameType,
          sharingRoomCode: sharingCode || undefined,
        }),
      });
      setActiveGameRoom(res.room);
      socketRef.current?.emit('game:join', { roomCode: res.room.roomCode });
      if (invitePeer && sharingCode) {
        socketRef.current?.emit('game:invite', {
          sharingCode,
          roomCode: res.room.roomCode,
          gameType,
        });
      }
      return res.room;
    },
    []
  );

  const joinGameRoom = useCallback((roomCode: string) => {
    socketRef.current?.emit('game:join', { roomCode: roomCode.trim().toUpperCase() });
  }, []);

  const sendGameMove = useCallback((roomCode: string, move: Record<string, unknown>) => {
    socketRef.current?.emit('game:move', { roomCode, move });
  }, []);

  const requestRematch = useCallback((roomCode: string) => {
    socketRef.current?.emit('game:rematch', { roomCode });
  }, []);

  const respondToGameInvite = useCallback(
    async (inviteId: number, accept: boolean, roomCode: string) => {
      setGameInvitations((prev) => prev.filter((i) => i.id !== inviteId));
      await apiFetch(`/api/games/invitations/${inviteId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ accept }),
      }).catch(() => {});
      if (accept) {
        socketRef.current?.emit('game:join', { roomCode });
      }
    },
    []
  );

  return (
    <TransferManagerContext.Provider
      value={{
        socketConnected,
        peerSession,
        transfers,
        incomingOffers,
        activeGameRoom,
        gameInvitations,
        downloadedUrls,
        createSharingRoom,
        joinSharingRoom,
        leaveSharingRoom,
        startFileTransfer,
        acceptIncomingTransfer,
        rejectIncomingTransfer,
        pauseTransfer,
        resumeTransfer,
        cancelTransfer,
        retryTransfer,
        downloadCompletedTransfer,
        createGameRoom,
        joinGameRoom,
        sendGameMove,
        requestRematch,
        respondToGameInvite,
        refreshTransfersFromServer,
      }}
    >
      {children}
    </TransferManagerContext.Provider>
  );
};

export function useTransferManager(): TransferManagerContextValue {
  const ctx = useContext(TransferManagerContext);
  if (!ctx) throw new Error('useTransferManager must be used inside TransferManagerProvider');
  return ctx;
}
