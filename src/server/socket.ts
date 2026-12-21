import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { eq } from 'drizzle-orm';
import { authenticateToken, parseCookieHeader, type AuthenticatedUser } from './auth.ts';
import { db } from '../db/index.ts';
import { gameResults, gameRooms, notifications, sharingRooms, users } from '../db/schema.ts';
import {
  applyConnectFourMove,
  applyQuizMove,
  applyRockPaperScissorsMove,
  applyTicTacToeMove,
  createInitialGameState,
  sanitizeStateForClient,
  type AnyGameState,
} from './gameEngine.ts';
import type {
  ConnectFourState,
  GameType,
  MultiplayerQuizState,
  RockPaperScissorsState,
  RpsChoice,
  TicTacToeState,
} from '../types/shared.ts';

interface AuthedSocket extends Socket {
  authUser?: AuthenticatedUser;
}

export function attachSocketServer(httpServer: HttpServer) {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: true,
      credentials: true,
    },
    maxHttpBufferSize: 2 * 1024 * 1024, // 2 MB per socket packet for relay chunk fallback
  });

  io.use(async (socket: AuthedSocket, next) => {
    try {
      const authToken = socket.handshake.auth?.token;
      const cookieToken = parseCookieHeader(socket.handshake.headers.cookie, 'sp_session');
      const token = typeof authToken === 'string' && authToken ? authToken : cookieToken;

      if (!token) {
        next(new Error('Authentication required'));
        return;
      }

      const user = await authenticateToken(token);
      if (!user) {
        next(new Error('Invalid session'));
        return;
      }
      socket.authUser = user;
      next();
    } catch {
      next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', (socket: AuthedSocket) => {
    const user = socket.authUser!;
    socket.join(`user:${user.id}`);

    // --- SHARING ROOM & WEBRTC SIGNALING ---

    socket.on('room:join', async (payload: { code?: string }) => {
      try {
        const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : '';
        if (!code) return;

        const [room] = await db.select().from(sharingRooms).where(eq(sharingRooms.code, code));
        if (!room || room.expiresAt.getTime() < Date.now()) {
          socket.emit('room:error', { code, error: 'Sharing room expired or not found.' });
          return;
        }

        if (room.senderId !== user.id && room.receiverId !== user.id) {
          await db
            .update(sharingRooms)
            .set({ receiverId: user.id, status: 'connected', updatedAt: new Date() })
            .where(eq(sharingRooms.id, room.id));
        }

        const roomChannel = `share:${code}`;
        socket.join(roomChannel);

        // Notify peers already in the room
        socket.to(roomChannel).emit('room:peer-joined', {
          code,
          peer: { id: user.id, fullName: user.fullName, email: user.email },
        });

        // Tell the joining client who else is currently in this Socket.IO room
        const socketsInRoom = await io.in(roomChannel).fetchSockets();
        const peers = socketsInRoom
          .filter((s) => (s as unknown as AuthedSocket).authUser?.id !== user.id)
          .map((s) => {
            const au = (s as unknown as AuthedSocket).authUser!;
            return { id: au.id, fullName: au.fullName, email: au.email };
          });

        socket.emit('room:joined', {
          code,
          role: room.senderId === user.id ? 'sender' : 'receiver',
          peers,
        });
      } catch (err) {
        console.error('room:join error:', err);
      }
    });

    socket.on('room:leave', (payload: { code?: string }) => {
      const code = typeof payload?.code === 'string' ? payload.code.trim().toUpperCase() : '';
      if (!code) return;
      const roomChannel = `share:${code}`;
      socket.leave(roomChannel);
      socket.to(roomChannel).emit('room:peer-left', { code, userId: user.id });
    });

    socket.on('webrtc:offer', (payload: { code: string; sdp: RTCSessionDescriptionInit }) => {
      if (!payload?.code || !payload?.sdp) return;
      socket.to(`share:${payload.code.toUpperCase()}`).emit('webrtc:offer', {
        code: payload.code.toUpperCase(),
        sdp: payload.sdp,
        fromUserId: user.id,
        fromName: user.fullName,
      });
    });

    socket.on('webrtc:answer', (payload: { code: string; sdp: RTCSessionDescriptionInit }) => {
      if (!payload?.code || !payload?.sdp) return;
      socket.to(`share:${payload.code.toUpperCase()}`).emit('webrtc:answer', {
        code: payload.code.toUpperCase(),
        sdp: payload.sdp,
        fromUserId: user.id,
      });
    });

    socket.on('webrtc:ice-candidate', (payload: { code: string; candidate: RTCIceCandidateInit }) => {
      if (!payload?.code || !payload?.candidate) return;
      socket.to(`share:${payload.code.toUpperCase()}`).emit('webrtc:ice-candidate', {
        code: payload.code.toUpperCase(),
        candidate: payload.candidate,
        fromUserId: user.id,
      });
    });

    // --- TRANSFER COORDINATION & RELAY FALLBACK ---

    socket.on('transfer:offer-metadata', (payload: Record<string, unknown>) => {
      const code = typeof payload?.sharingCode === 'string' ? payload.sharingCode.toUpperCase() : '';
      if (!code) return;
      socket.to(`share:${code}`).emit('transfer:offer-metadata', {
        ...payload,
        senderId: user.id,
        senderName: user.fullName,
      });
    });

    socket.on('transfer:accept', (payload: { sharingCode: string; transferUuid: string; resumeFromIndices?: number[] }) => {
      if (!payload?.sharingCode || !payload?.transferUuid) return;
      socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('transfer:accepted', {
        transferUuid: payload.transferUuid,
        receiverId: user.id,
        receiverName: user.fullName,
        resumeFromIndices: payload.resumeFromIndices || [],
      });
    });

    socket.on('transfer:reject', (payload: { sharingCode: string; transferUuid: string }) => {
      if (!payload?.sharingCode || !payload?.transferUuid) return;
      socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('transfer:rejected', {
        transferUuid: payload.transferUuid,
        receiverName: user.fullName,
      });
    });

    socket.on('transfer:control', (payload: { sharingCode: string; transferUuid: string; action: string }) => {
      if (!payload?.sharingCode || !payload?.transferUuid) return;
      socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('transfer:control', {
        ...payload,
        fromUserId: user.id,
      });
    });

    socket.on(
      'transfer:relay-chunk',
      (payload: {
        sharingCode: string;
        transferUuid: string;
        index: number;
        totalChunks: number;
        checksum: string;
        data: ArrayBuffer;
      }) => {
        if (!payload?.sharingCode || !payload?.transferUuid) return;
        socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('transfer:relay-chunk', payload);
      }
    );

    socket.on(
      'transfer:chunk-ack',
      (payload: { sharingCode: string; transferUuid: string; receivedCount: number; lastIndex: number }) => {
        if (!payload?.sharingCode || !payload?.transferUuid) return;
        socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('transfer:chunk-ack', payload);
      }
    );

    // --- MULTIPLAYER GAMING (ISOLATED FROM FILE TRANSFER ROOMS) ---

    const emitGameStateToRoom = async (roomRow: typeof gameRooms.$inferSelect) => {
      const [hostUser] = await db
        .select({ id: users.id, fullName: users.fullName })
        .from(users)
        .where(eq(users.id, roomRow.hostId));
      const guestUser = roomRow.guestId
        ? (
            await db
              .select({ id: users.id, fullName: users.fullName })
              .from(users)
              .where(eq(users.id, roomRow.guestId))
          )[0]
        : null;

      const parsedState = JSON.parse(roomRow.stateJson) as AnyGameState;
      const baseView = {
        roomCode: roomRow.roomCode,
        gameType: roomRow.gameType as GameType,
        hostId: roomRow.hostId,
        hostName: hostUser?.fullName || 'Host',
        guestId: roomRow.guestId,
        guestName: guestUser?.fullName || null,
        sharingRoomCode: roomRow.sharingRoomCode,
        status: roomRow.status as 'waiting' | 'playing' | 'finished',
        hostScore: roomRow.hostScore,
        guestScore: roomRow.guestScore,
      };

      io.to(`user:${roomRow.hostId}`).emit('game:state', {
        ...baseView,
        state: sanitizeStateForClient(roomRow.gameType as GameType, parsedState, 'host'),
      });

      if (roomRow.guestId) {
        io.to(`user:${roomRow.guestId}`).emit('game:state', {
          ...baseView,
          state: sanitizeStateForClient(roomRow.gameType as GameType, parsedState, 'guest'),
        });
      }

      // Also emit to room channel for spectators or newly joined sockets
      io.to(`game:${roomRow.roomCode}`).emit('game:room-updated', {
        roomCode: roomRow.roomCode,
        status: roomRow.status,
      });
    };

    socket.on('game:join', async (payload: { roomCode?: string }) => {
      try {
        const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
        if (!roomCode) return;

        let [room] = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, roomCode));
        if (!room) {
          socket.emit('game:error', { error: 'Game room not found.' });
          return;
        }

        if (room.hostId !== user.id && room.guestId === null) {
          const [updated] = await db
            .update(gameRooms)
            .set({ guestId: user.id, status: 'playing', updatedAt: new Date() })
            .where(eq(gameRooms.id, room.id))
            .returning();
          room = updated;
        } else if (room.hostId !== user.id && room.guestId !== user.id) {
          socket.emit('game:error', { error: 'This game room already has two players.' });
          return;
        }

        socket.join(`game:${roomCode}`);
        await emitGameStateToRoom(room);
      } catch (err) {
        console.error('game:join error:', err);
        socket.emit('game:error', { error: 'Unable to join game room.' });
      }
    });

    socket.on(
      'game:invite',
      async (payload: { sharingCode: string; roomCode: string; gameType: GameType }) => {
        if (!payload?.sharingCode || !payload?.roomCode) return;
        socket.to(`share:${payload.sharingCode.toUpperCase()}`).emit('game:invitation', {
          roomCode: payload.roomCode,
          gameType: payload.gameType,
          fromUserId: user.id,
          fromUserName: user.fullName,
          sharingRoomCode: payload.sharingCode.toUpperCase(),
        });
      }
    );

    socket.on(
      'game:move',
      async (payload: { roomCode: string; move: Record<string, unknown> }) => {
        try {
          const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
          if (!roomCode) return;

          const [room] = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, roomCode));
          if (!room) {
            socket.emit('game:error', { error: 'Game room not found.' });
            return;
          }

          let role: 'host' | 'guest';
          if (room.hostId === user.id) role = 'host';
          else if (room.guestId === user.id) role = 'guest';
          else {
            socket.emit('game:error', { error: 'You are not a participant in this match.' });
            return;
          }

          if (!room.guestId) {
            socket.emit('game:error', { error: 'Waiting for opponent to join the room.' });
            return;
          }

          const currentState = JSON.parse(room.stateJson) as AnyGameState;
          let nextState: AnyGameState;
          let finished = false;
          let roundWinner: 'host' | 'guest' | 'draw' | null = null;

          switch (room.gameType as GameType) {
            case 'tic_tac_toe': {
              const res = applyTicTacToeMove(
                currentState as TicTacToeState,
                role,
                Number(payload.move?.cellIndex)
              );
              nextState = res.nextState;
              finished = res.finished;
              roundWinner = res.roundWinner;
              break;
            }
            case 'rock_paper_scissors': {
              const res = applyRockPaperScissorsMove(
                currentState as RockPaperScissorsState,
                role,
                payload.move?.choice as RpsChoice
              );
              nextState = res.nextState;
              finished = res.finished;
              roundWinner = res.roundWinner;
              break;
            }
            case 'connect_four': {
              const res = applyConnectFourMove(
                currentState as ConnectFourState,
                role,
                Number(payload.move?.col)
              );
              nextState = res.nextState;
              finished = res.finished;
              roundWinner = res.roundWinner;
              break;
            }
            case 'quiz': {
              const res = applyQuizMove(currentState as MultiplayerQuizState, role, {
                action: payload.move?.action === 'next' ? 'next' : 'answer',
                answerIndex:
                  typeof payload.move?.answerIndex === 'number'
                    ? payload.move.answerIndex
                    : undefined,
              });
              nextState = res.nextState;
              finished = res.finished;
              roundWinner = res.roundWinner;
              break;
            }
            default:
              socket.emit('game:error', { error: 'Unknown game type.' });
              return;
          }

          const hostScore = room.hostScore + (roundWinner === 'host' ? 1 : 0);
          const guestScore = room.guestScore + (roundWinner === 'guest' ? 1 : 0);
          const status = finished ? 'finished' : 'playing';

          const [updated] = await db
            .update(gameRooms)
            .set({
              stateJson: JSON.stringify(nextState),
              status,
              hostScore,
              guestScore,
              updatedAt: new Date(),
            })
            .where(eq(gameRooms.id, room.id))
            .returning();

          if (finished) {
            const winnerId =
              roundWinner === 'host'
                ? room.hostId
                : roundWinner === 'guest'
                  ? room.guestId
                  : null;
            await db.insert(gameResults).values({
              gameRoomId: room.id,
              gameType: room.gameType,
              player1Id: room.hostId,
              player2Id: room.guestId,
              winnerId,
              isDraw: roundWinner === 'draw',
              player1Score: hostScore,
              player2Score: guestScore,
            });

            const summaryMsg =
              roundWinner === 'draw'
                ? `${room.gameType.replace(/_/g, ' ')} match ended in a draw.`
                : `Match complete in ${room.gameType.replace(/_/g, ' ')} (${hostScore} - ${guestScore}).`;

            for (const uid of [room.hostId, room.guestId].filter((v): v is number => v !== null)) {
              await db.insert(notifications).values({
                userId: uid,
                type: 'game_result',
                title: 'Game match finished',
                message: summaryMsg,
                metadataJson: JSON.stringify({ roomCode: room.roomCode }),
              });
            }
          }

          await emitGameStateToRoom(updated);
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Invalid move.';
          socket.emit('game:error', { error: message });
        }
      }
    );

    socket.on('game:rematch', async (payload: { roomCode: string }) => {
      try {
        const roomCode = typeof payload?.roomCode === 'string' ? payload.roomCode.trim().toUpperCase() : '';
        if (!roomCode) return;

        const [room] = await db.select().from(gameRooms).where(eq(gameRooms.roomCode, roomCode));
        if (!room || (room.hostId !== user.id && room.guestId !== user.id)) return;

        const freshState = createInitialGameState(room.gameType as GameType);
        const [updated] = await db
          .update(gameRooms)
          .set({
            stateJson: JSON.stringify(freshState),
            status: room.guestId ? 'playing' : 'waiting',
            updatedAt: new Date(),
          })
          .where(eq(gameRooms.id, room.id))
          .returning();

        await emitGameStateToRoom(updated);
      } catch (err) {
        console.error('game:rematch error:', err);
      }
    });
  });

  return io;
}
