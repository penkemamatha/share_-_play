import crypto from 'node:crypto';
import express from 'express';
import rateLimit from 'express-rate-limit';
import { and, desc, eq, inArray, isNull, or } from 'drizzle-orm';
import { db } from '../db/index.ts';
import {
  devices,
  gameInvitations,
  gameResults,
  gameRooms,
  notifications,
  sessions,
  sharingRooms,
  transferChunks,
  transfers,
  userSettings,
  users,
} from '../db/schema.ts';
import {
  clearSessionCookie,
  ensureUserSettings,
  hashPassword,
  requireAuth,
  setSessionCookie,
  signAppJwt,
  syncFirebaseUser,
  verifyPassword,
  type AuthRequest,
} from './auth.ts';
import { adminAuth } from '../lib/firebase-admin.ts';
import { createInitialGameState, sanitizeStateForClient } from './gameEngine.ts';
import type { GameType } from '../types/shared.ts';

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
const ALLOWED_GAME_TYPES: GameType[] = [
  'tic_tac_toe',
  'rock_paper_scissors',
  'connect_four',
  'quiz',
];

function generateRoomCode(length = 6): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let out = '';
  for (let i = 0; i < length; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function parseDeviceInfo(userAgent: string) {
  let platform = 'Web Browser';
  if (/android/i.test(userAgent)) platform = 'Android';
  else if (/iphone|ipad|ipod/i.test(userAgent)) platform = 'iOS';
  else if (/mac/i.test(userAgent)) platform = 'macOS';
  else if (/windows/i.test(userAgent)) platform = 'Windows';
  else if (/linux/i.test(userAgent)) platform = 'Linux';

  let browser = 'Browser';
  if (/edg/i.test(userAgent)) browser = 'Edge';
  else if (/chrome|crios/i.test(userAgent)) browser = 'Chrome';
  else if (/firefox|fxios/i.test(userAgent)) browser = 'Firefox';
  else if (/safari/i.test(userAgent)) browser = 'Safari';

  return {
    platform,
    deviceName: `${browser} on ${platform}`,
  };
}

export function createApiRouter() {
  const router = express.Router();

  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 40,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many authentication attempts. Please try again shortly.' },
  });

  const apiLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 240,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Rate limit exceeded. Please slow down.' },
  });

  router.use(apiLimiter);

  router.get('/health', (_req, res) => {
    res.json({ status: 'ok', service: 'share-and-play' });
  });

  // --- AUTHENTICATION ---

  router.post('/auth/register', authLimiter, async (req, res) => {
    try {
      const { fullName, email, mobileNumber, password, confirmPassword } = req.body ?? {};

      if (typeof fullName !== 'string' || fullName.trim().length < 2) {
        res.status(400).json({ error: 'Full name must be at least 2 characters.' });
        return;
      }
      if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (typeof password !== 'string' || password.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters.' });
        return;
      }
      if (password !== confirmPassword) {
        res.status(400).json({ error: 'Passwords do not match.' });
        return;
      }

      const normalizedEmail = email.trim().toLowerCase();
      const existing = await db
        .select({ id: users.id })
        .from(users)
        .where(eq(users.email, normalizedEmail));

      if (existing.length > 0) {
        res.status(409).json({ error: 'An account with this email already exists.' });
        return;
      }

      const passwordHash = await hashPassword(password);
      const uid = `sp_${crypto.randomUUID()}`;
      const [createdUser] = await db
        .insert(users)
        .values({
          uid,
          fullName: fullName.trim(),
          email: normalizedEmail,
          mobileNumber: typeof mobileNumber === 'string' && mobileNumber.trim() ? mobileNumber.trim() : null,
          passwordHash,
        })
        .returning();

      await ensureUserSettings(createdUser.id);

      const ua = req.headers['user-agent'] || 'Unknown';
      const { platform, deviceName } = parseDeviceInfo(ua);
      await db.insert(devices).values({
        userId: createdUser.id,
        deviceName,
        platform,
        userAgent: ua.slice(0, 250),
      });

      const tokenId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db.insert(sessions).values({
        userId: createdUser.id,
        tokenId,
        deviceName,
        ipAddress: req.ip || null,
        expiresAt,
      });

      const token = signAppJwt({
        userId: createdUser.id,
        uid: createdUser.uid,
        email: createdUser.email,
        tokenId,
      });

      setSessionCookie(res, token);

      const [settings] = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, createdUser.id));

      res.status(201).json({
        user: {
          id: createdUser.id,
          uid: createdUser.uid,
          fullName: createdUser.fullName,
          email: createdUser.email,
          mobileNumber: createdUser.mobileNumber,
          avatarUrl: createdUser.avatarUrl,
          createdAt: createdUser.createdAt.toISOString(),
        },
        token,
        settings,
      });
    } catch (error) {
      console.error('Registration error:', error);
      res.status(500).json({ error: 'Unable to complete registration. Please try again.' });
    }
  });

  router.post('/auth/login', authLimiter, async (req, res) => {
    try {
      const { identifier, password } = req.body ?? {};
      if (typeof identifier !== 'string' || !identifier.trim() || typeof password !== 'string') {
        res.status(400).json({ error: 'Email or User ID and password are required.' });
        return;
      }

      const trimmed = identifier.trim();
      const [userRow] = await db
        .select()
        .from(users)
        .where(or(eq(users.email, trimmed.toLowerCase()), eq(users.uid, trimmed)));

      if (!userRow || !userRow.passwordHash) {
        res.status(401).json({ error: 'Invalid credentials. Check your email/ID and password.' });
        return;
      }

      const valid = await verifyPassword(password, userRow.passwordHash);
      if (!valid) {
        res.status(401).json({ error: 'Invalid credentials. Check your email/ID and password.' });
        return;
      }

      await ensureUserSettings(userRow.id);

      const ua = req.headers['user-agent'] || 'Unknown';
      const { platform, deviceName } = parseDeviceInfo(ua);
      await db.insert(devices).values({
        userId: userRow.id,
        deviceName,
        platform,
        userAgent: ua.slice(0, 250),
      });

      const tokenId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db.insert(sessions).values({
        userId: userRow.id,
        tokenId,
        deviceName,
        ipAddress: req.ip || null,
        expiresAt,
      });

      const token = signAppJwt({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        tokenId,
      });

      setSessionCookie(res, token);

      const [settings] = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, userRow.id));

      res.json({
        user: {
          id: userRow.id,
          uid: userRow.uid,
          fullName: userRow.fullName,
          email: userRow.email,
          mobileNumber: userRow.mobileNumber,
          avatarUrl: userRow.avatarUrl,
          createdAt: userRow.createdAt.toISOString(),
        },
        token,
        settings,
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Unable to sign in. Please try again.' });
    }
  });

  router.post('/auth/firebase-sync', authLimiter, async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        res.status(401).json({ error: 'Missing Firebase token.' });
        return;
      }
      const idToken = authHeader.slice('Bearer '.length).trim();
      const decoded = await adminAuth.verifyIdToken(idToken);
      const email = decoded.email ?? `${decoded.uid}@firebase.local`;
      const userRow = await syncFirebaseUser(decoded.uid, email, decoded.name, decoded.picture);

      const ua = req.headers['user-agent'] || 'Unknown';
      const { platform, deviceName } = parseDeviceInfo(ua);
      await db.insert(devices).values({
        userId: userRow.id,
        deviceName,
        platform,
        userAgent: ua.slice(0, 250),
      });

      const tokenId = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      await db.insert(sessions).values({
        userId: userRow.id,
        tokenId,
        deviceName: `${deviceName} (Google)`,
        ipAddress: req.ip || null,
        expiresAt,
      });

      const appToken = signAppJwt({
        userId: userRow.id,
        uid: userRow.uid,
        email: userRow.email,
        tokenId,
      });
      setSessionCookie(res, appToken);

      const [settings] = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, userRow.id));

      res.json({
        user: {
          id: userRow.id,
          uid: userRow.uid,
          fullName: userRow.fullName,
          email: userRow.email,
          mobileNumber: userRow.mobileNumber,
          avatarUrl: userRow.avatarUrl,
          createdAt: userRow.createdAt.toISOString(),
        },
        token: appToken,
        settings,
      });
    } catch (error) {
      console.error('Firebase sync error:', error);
      res.status(401).json({ error: 'Invalid Google authentication token.' });
    }
  });

  router.post('/auth/forgot-password', authLimiter, async (req, res) => {
    const { email } = req.body ?? {};
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      res.status(400).json({ error: 'Please provide a valid email address.' });
      return;
    }
    res.json({
      message:
        'If an account exists for that email, password recovery instructions have been queued. You can also sign in with Google if your account is linked.',
    });
  });

  router.post('/auth/logout', requireAuth, async (req: AuthRequest, res) => {
    try {
      if (req.authUser?.tokenId) {
        await db
          .update(sessions)
          .set({ revokedAt: new Date() })
          .where(eq(sessions.tokenId, req.authUser.tokenId));
      }
      clearSessionCookie(res);
      res.json({ ok: true });
    } catch (error) {
      console.error('Logout error:', error);
      clearSessionCookie(res);
      res.json({ ok: true });
    }
  });

  router.get('/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      await ensureUserSettings(user.id);
      const [settings] = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, user.id));

      const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));

      let socketToken: string | undefined;
      if (user.tokenId) {
        socketToken = signAppJwt({
          userId: user.id,
          uid: user.uid,
          email: user.email,
          tokenId: user.tokenId,
        });
      }

      res.json({
        user: {
          id: dbUser.id,
          uid: dbUser.uid,
          fullName: dbUser.fullName,
          email: dbUser.email,
          mobileNumber: dbUser.mobileNumber,
          avatarUrl: dbUser.avatarUrl,
          createdAt: dbUser.createdAt.toISOString(),
        },
        settings,
        token: socketToken,
      });
    } catch (error) {
      console.error('Failed to load profile:', error);
      res.status(500).json({ error: 'Failed to load profile.' });
    }
  });

  // --- WEBRTC ICE CONFIGURATION ---

  router.get('/rtc/ice-servers', requireAuth, (_req, res) => {
    const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
      { urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] },
    ];

    const turnUrls = process.env['TURN_URLS'];
    const turnUser = process.env['TURN_USERNAME'];
    const turnCred = process.env['TURN_CREDENTIAL'];

    if (turnUrls && turnUrls.trim().length > 0) {
      const server: { urls: string[]; username?: string; credential?: string } = {
        urls: turnUrls.split(',').map((u) => u.trim()).filter(Boolean),
      };
      if (turnUser) server.username = turnUser;
      if (turnCred) server.credential = turnCred;
      iceServers.push(server);
    }

    res.json({
      iceServers,
      turnConfigured: Boolean(turnUrls && turnUrls.trim().length > 0),
    });
  });

  // --- SHARING ROOMS ---

  router.post('/rooms/create', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      let code = generateRoomCode(6);
      for (let i = 0; i < 4; i++) {
        const dup = await db
          .select({ id: sharingRooms.id })
          .from(sharingRooms)
          .where(eq(sharingRooms.code, code));
        if (dup.length === 0) break;
        code = generateRoomCode(6);
      }

      const expiresAt = new Date(Date.now() + 2 * 60 * 60 * 1000);
      const [room] = await db
        .insert(sharingRooms)
        .values({
          code,
          senderId: user.id,
          status: 'waiting',
          expiresAt,
        })
        .returning();

      res.status(201).json({
        room: {
          id: room.id,
          code: room.code,
          senderId: room.senderId,
          senderName: user.fullName,
          status: room.status,
          expiresAt: room.expiresAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Create room error:', error);
      res.status(500).json({ error: 'Unable to create sharing room.' });
    }
  });

  router.post('/rooms/join', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const rawCode = req.body?.code;
      if (typeof rawCode !== 'string' || rawCode.trim().length < 4) {
        res.status(400).json({ error: 'Please enter a valid sharing code.' });
        return;
      }
      const code = rawCode.trim().toUpperCase();

      const [room] = await db.select().from(sharingRooms).where(eq(sharingRooms.code, code));
      if (!room) {
        res.status(404).json({ error: 'Sharing code not found.' });
        return;
      }
      if (room.expiresAt.getTime() < Date.now() || room.status === 'expired' || room.status === 'closed') {
        res.status(410).json({ error: 'This sharing code has expired.' });
        return;
      }

      const [sender] = await db.select().from(users).where(eq(users.id, room.senderId));
      if (!sender) {
        res.status(404).json({ error: 'Sender account unavailable.' });
        return;
      }

      if (room.senderId !== user.id) {
        await db
          .update(sharingRooms)
          .set({ receiverId: user.id, status: 'connected', updatedAt: new Date() })
          .where(eq(sharingRooms.id, room.id));
      }

      res.json({
        room: {
          id: room.id,
          code: room.code,
          senderId: room.senderId,
          senderName: sender.fullName,
          senderEmail: sender.email,
          receiverId: room.senderId === user.id ? room.receiverId : user.id,
          status: 'connected',
          expiresAt: room.expiresAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Join room error:', error);
      res.status(500).json({ error: 'Unable to connect to sharing room.' });
    }
  });

  // --- TRANSFERS & CHUNKS ---

  router.post('/transfers', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const {
        transferUuid,
        sharingCode,
        fileName,
        fileSize,
        mimeType,
        checksumSha256,
        chunkSize,
        totalChunks,
        transportMode,
      } = req.body ?? {};

      if (
        typeof transferUuid !== 'string' ||
        typeof fileName !== 'string' ||
        typeof fileSize !== 'number' ||
        fileSize <= 0 ||
        fileSize > MAX_FILE_SIZE_BYTES ||
        typeof chunkSize !== 'number' ||
        chunkSize <= 0 ||
        typeof totalChunks !== 'number' ||
        totalChunks <= 0
      ) {
        res.status(400).json({ error: 'Invalid file transfer metadata or file exceeds 10 GB limit.' });
        return;
      }

      let sharingRoomId: number | null = null;
      let receiverId: number | null = null;

      if (typeof sharingCode === 'string' && sharingCode.trim()) {
        const [room] = await db
          .select()
          .from(sharingRooms)
          .where(eq(sharingRooms.code, sharingCode.trim().toUpperCase()));
        if (room) {
          sharingRoomId = room.id;
          receiverId = room.receiverId ?? null;
        }
      }

      const [existing] = await db
        .select()
        .from(transfers)
        .where(eq(transfers.transferUuid, transferUuid));

      if (existing) {
        res.json({ transfer: existing });
        return;
      }

      const [created] = await db
        .insert(transfers)
        .values({
          transferUuid,
          sharingRoomId,
          senderId: user.id,
          receiverId,
          fileName: fileName.slice(0, 260),
          fileSize,
          mimeType: typeof mimeType === 'string' ? mimeType.slice(0, 120) : 'application/octet-stream',
          checksumSha256: typeof checksumSha256 === 'string' ? checksumSha256 : '',
          chunkSize,
          totalChunks,
          status: 'awaiting_acceptance',
          transportMode: transportMode === 'relay_fallback' ? 'relay_fallback' : 'webrtc',
          startedAt: new Date(),
        })
        .returning();

      res.status(201).json({ transfer: created });
    } catch (error) {
      console.error('Create transfer error:', error);
      res.status(500).json({ error: 'Unable to initialize transfer.' });
    }
  });

  router.get('/transfers', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const rows = await db
        .select()
        .from(transfers)
        .where(or(eq(transfers.senderId, user.id), eq(transfers.receiverId, user.id)))
        .orderBy(desc(transfers.updatedAt))
        .limit(50);

      const userIds = Array.from(
        new Set(rows.flatMap((r) => [r.senderId, r.receiverId].filter((v): v is number => v !== null)))
      );
      const userMap = new Map<number, string>();
      if (userIds.length > 0) {
        const matchedUsers = await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, userIds));
        matchedUsers.forEach((u) => userMap.set(u.id, u.fullName));
      }

      const roomIds = Array.from(
        new Set(rows.map((r) => r.sharingRoomId).filter((v): v is number => v !== null))
      );
      const roomCodeMap = new Map<number, string>();
      if (roomIds.length > 0) {
        const matchedRooms = await db
          .select({ id: sharingRooms.id, code: sharingRooms.code })
          .from(sharingRooms)
          .where(inArray(sharingRooms.id, roomIds));
        matchedRooms.forEach((rm) => roomCodeMap.set(rm.id, rm.code));
      }

      res.json({
        transfers: rows.map((r) => ({
          id: r.id,
          transferUuid: r.transferUuid,
          sharingCode: r.sharingRoomId ? roomCodeMap.get(r.sharingRoomId) || '' : '',
          senderId: r.senderId,
          senderName: userMap.get(r.senderId) || 'Sender',
          receiverId: r.receiverId,
          receiverName: r.receiverId ? userMap.get(r.receiverId) || 'Receiver' : null,
          direction: r.senderId === user.id ? 'send' : 'receive',
          fileName: r.fileName,
          fileSize: r.fileSize,
          mimeType: r.mimeType,
          checksumSha256: r.checksumSha256,
          chunkSize: r.chunkSize,
          totalChunks: r.totalChunks,
          receivedChunksCount: r.receivedChunksCount,
          bytesTransferred: r.bytesTransferred,
          status: r.status,
          transportMode: r.transportMode,
          createdAt: r.createdAt.toISOString(),
          updatedAt: r.updatedAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('List transfers error:', error);
      res.status(500).json({ error: 'Unable to fetch transfers.' });
    }
  });

  router.get('/transfers/:uuid', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const uuid = req.params['uuid'];
      const [row] = await db.select().from(transfers).where(eq(transfers.transferUuid, uuid));
      if (!row) {
        res.status(404).json({ error: 'Transfer not found.' });
        return;
      }
      if (row.senderId !== user.id && row.receiverId !== user.id) {
        res.status(403).json({ error: 'Access denied for this transfer.' });
        return;
      }
      const chunks = await db
        .select({ chunkIndex: transferChunks.chunkIndex })
        .from(transferChunks)
        .where(eq(transferChunks.transferId, row.id));

      res.json({
        transfer: row,
        receivedIndices: chunks.map((c) => c.chunkIndex),
      });
    } catch (error) {
      console.error('Get transfer error:', error);
      res.status(500).json({ error: 'Unable to fetch transfer state.' });
    }
  });

  router.patch('/transfers/:uuid', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const uuid = req.params['uuid'];
      const [row] = await db.select().from(transfers).where(eq(transfers.transferUuid, uuid));
      if (!row) {
        res.status(404).json({ error: 'Transfer not found.' });
        return;
      }

      // If receiver is accepting for the first time, bind receiverId
      let receiverId = row.receiverId;
      if (!receiverId && row.senderId !== user.id) {
        receiverId = user.id;
      }
      if (row.senderId !== user.id && receiverId !== user.id) {
        res.status(403).json({ error: 'Not authorized to update this transfer.' });
        return;
      }

      const { status, receivedChunksCount, bytesTransferred, transportMode, checksumSha256 } =
        req.body ?? {};

      const updates: Record<string, unknown> = {
        receiverId,
        updatedAt: new Date(),
      };
      if (typeof status === 'string') updates.status = status;
      if (typeof receivedChunksCount === 'number') updates.receivedChunksCount = receivedChunksCount;
      if (typeof bytesTransferred === 'number') updates.bytesTransferred = bytesTransferred;
      if (typeof transportMode === 'string') updates.transportMode = transportMode;
      if (typeof checksumSha256 === 'string' && checksumSha256) updates.checksumSha256 = checksumSha256;
      if (status === 'completed') updates.completedAt = new Date();

      const [updated] = await db
        .update(transfers)
        .set(updates)
        .where(eq(transfers.id, row.id))
        .returning();

      if (status === 'completed' || status === 'interrupted') {
        const notifyType = status === 'completed' ? 'transfer_completed' : 'transfer_interrupted';
        const title =
          status === 'completed' ? 'File transfer completed' : 'File transfer interrupted';
        const message =
          status === 'completed'
            ? `${row.fileName} finished transferring cleanly.`
            : `${row.fileName} was interrupted and can be resumed.`;

        const targets = [row.senderId, receiverId].filter((v): v is number => v !== null);
        for (const targetUserId of Array.from(new Set(targets))) {
          await db.insert(notifications).values({
            userId: targetUserId,
            type: notifyType,
            title,
            message,
            metadataJson: JSON.stringify({ transferUuid: row.transferUuid }),
          });
        }
      }

      res.json({ transfer: updated });
    } catch (error) {
      console.error('Update transfer error:', error);
      res.status(500).json({ error: 'Unable to update transfer.' });
    }
  });

  router.post('/transfers/:uuid/chunks', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const uuid = req.params['uuid'];
      const [row] = await db.select().from(transfers).where(eq(transfers.transferUuid, uuid));
      if (!row) {
        res.status(404).json({ error: 'Transfer not found.' });
        return;
      }
      if (row.senderId !== user.id && row.receiverId !== user.id) {
        res.status(403).json({ error: 'Access denied.' });
        return;
      }

      const chunks = req.body?.chunks;
      if (!Array.isArray(chunks) || chunks.length === 0) {
        res.status(400).json({ error: 'Chunks array required.' });
        return;
      }

      const valuesToInsert = chunks
        .filter(
          (c: unknown): c is { index: number; byteLength: number; checksum?: string } =>
            typeof c === 'object' &&
            c !== null &&
            typeof (c as { index: unknown }).index === 'number' &&
            typeof (c as { byteLength: unknown }).byteLength === 'number'
        )
        .slice(0, 500)
        .map((c) => ({
          transferId: row.id,
          chunkIndex: c.index,
          byteLength: c.byteLength,
          checksum: typeof c.checksum === 'string' ? c.checksum : null,
          status: 'received',
        }));

      if (valuesToInsert.length > 0) {
        await db
          .insert(transferChunks)
          .values(valuesToInsert)
          .onConflictDoNothing({ target: [transferChunks.transferId, transferChunks.chunkIndex] });
      }

      const allReceived = await db
        .select({ chunkIndex: transferChunks.chunkIndex, byteLength: transferChunks.byteLength })
        .from(transferChunks)
        .where(eq(transferChunks.transferId, row.id));

      const totalBytes = allReceived.reduce((sum, c) => sum + c.byteLength, 0);
      await db
        .update(transfers)
        .set({
          receivedChunksCount: allReceived.length,
          bytesTransferred: totalBytes,
          updatedAt: new Date(),
        })
        .where(eq(transfers.id, row.id));

      res.json({
        receivedChunksCount: allReceived.length,
        bytesTransferred: totalBytes,
      });
    } catch (error) {
      console.error('Chunk checkpoint error:', error);
      res.status(500).json({ error: 'Unable to record chunks.' });
    }
  });

  // --- DASHBOARD SUMMARY ---

  router.get('/dashboard/summary', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const userTransfers = await db
        .select()
        .from(transfers)
        .where(or(eq(transfers.senderId, user.id), eq(transfers.receiverId, user.id)))
        .orderBy(desc(transfers.updatedAt))
        .limit(15);

      const userRooms = await db
        .select()
        .from(gameRooms)
        .where(or(eq(gameRooms.hostId, user.id), eq(gameRooms.guestId, user.id), eq(gameRooms.status, 'waiting')))
        .orderBy(desc(gameRooms.updatedAt))
        .limit(15);

      const recentResults = await db
        .select()
        .from(gameResults)
        .where(or(eq(gameResults.player1Id, user.id), eq(gameResults.player2Id, user.id)))
        .orderBy(desc(gameResults.playedAt))
        .limit(10);

      const unreadNotifs = await db
        .select({ id: notifications.id })
        .from(notifications)
        .where(and(eq(notifications.userId, user.id), eq(notifications.isRead, false)));

      const activeTransferCount = userTransfers.filter((t) =>
        ['pending', 'awaiting_acceptance', 'transferring', 'paused'].includes(t.status)
      ).length;

      const availableGamesCount = userRooms.filter((r) => r.status !== 'finished').length;

      res.json({
        activeTransferCount,
        availableGamesCount,
        unreadNotificationsCount: unreadNotifs.length,
        recentTransfers: userTransfers.slice(0, 6),
        recentGameResults: recentResults,
      });
    } catch (error) {
      console.error('Dashboard summary error:', error);
      res.status(500).json({ error: 'Unable to load dashboard summary.' });
    }
  });

  // --- MULTIPLAYER GAMES ---

  router.get('/games/rooms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const rooms = await db
        .select()
        .from(gameRooms)
        .where(or(eq(gameRooms.hostId, user.id), eq(gameRooms.guestId, user.id), eq(gameRooms.status, 'waiting')))
        .orderBy(desc(gameRooms.updatedAt))
        .limit(20);

      const userIds = Array.from(
        new Set(rooms.flatMap((r) => [r.hostId, r.guestId].filter((v): v is number => v !== null)))
      );
      const userMap = new Map<number, string>();
      if (userIds.length > 0) {
        const rows = await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, userIds));
        rows.forEach((u) => userMap.set(u.id, u.fullName));
      }

      const invites = await db
        .select()
        .from(gameInvitations)
        .where(and(eq(gameInvitations.toUserId, user.id), eq(gameInvitations.status, 'pending')))
        .orderBy(desc(gameInvitations.createdAt));

      const inviterIds = Array.from(new Set(invites.map((i) => i.fromUserId)));
      if (inviterIds.length > 0) {
        const rows = await db
          .select({ id: users.id, fullName: users.fullName })
          .from(users)
          .where(inArray(users.id, inviterIds));
        rows.forEach((u) => userMap.set(u.id, u.fullName));
      }

      res.json({
        rooms: rooms.map((r) => {
          const role = r.hostId === user.id ? 'host' : 'guest';
          const parsedState = JSON.parse(r.stateJson);
          return {
            roomCode: r.roomCode,
            gameType: r.gameType,
            hostId: r.hostId,
            hostName: userMap.get(r.hostId) || 'Host',
            guestId: r.guestId,
            guestName: r.guestId ? userMap.get(r.guestId) || 'Player 2' : null,
            sharingRoomCode: r.sharingRoomCode,
            status: r.status,
            hostScore: r.hostScore,
            guestScore: r.guestScore,
            state: sanitizeStateForClient(r.gameType as GameType, parsedState, role),
          };
        }),
        invitations: invites.map((i) => ({
          id: i.id,
          roomCode: i.roomCode,
          gameType: i.gameType,
          fromUserId: i.fromUserId,
          fromUserName: userMap.get(i.fromUserId) || 'Peer',
          toUserId: i.toUserId,
          sharingRoomCode: i.sharingRoomCode,
          status: i.status,
          createdAt: i.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      console.error('List game rooms error:', error);
      res.status(500).json({ error: 'Unable to load game rooms.' });
    }
  });

  router.post('/games/rooms', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { gameType, sharingRoomCode } = req.body ?? {};
      if (!ALLOWED_GAME_TYPES.includes(gameType)) {
        res.status(400).json({ error: 'Unsupported game type.' });
        return;
      }

      const roomCode = `GM-${generateRoomCode(4)}`;
      const initialState = createInitialGameState(gameType);

      let guestId: number | null = null;
      let cleanShareCode: string | null = null;

      if (typeof sharingRoomCode === 'string' && sharingRoomCode.trim()) {
        cleanShareCode = sharingRoomCode.trim().toUpperCase();
        const [shareRoom] = await db
          .select()
          .from(sharingRooms)
          .where(eq(sharingRooms.code, cleanShareCode));
        if (shareRoom) {
          const peerId = shareRoom.senderId === user.id ? shareRoom.receiverId : shareRoom.senderId;
          if (peerId && peerId !== user.id) {
            await db.insert(gameInvitations).values({
              roomCode,
              gameType,
              fromUserId: user.id,
              toUserId: peerId,
              sharingRoomCode: cleanShareCode,
              status: 'pending',
            });
            await db.insert(notifications).values({
              userId: peerId,
              type: 'game_invitation',
              title: 'Game invitation received',
              message: `${user.fullName} invited you to play ${gameType.replace(/_/g, ' ')}.`,
              metadataJson: JSON.stringify({ roomCode, gameType, sharingRoomCode: cleanShareCode }),
            });
          }
        }
      }

      const [created] = await db
        .insert(gameRooms)
        .values({
          roomCode,
          gameType,
          hostId: user.id,
          guestId,
          sharingRoomCode: cleanShareCode,
          status: 'waiting',
          stateJson: JSON.stringify(initialState),
        })
        .returning();

      res.status(201).json({
        room: {
          roomCode: created.roomCode,
          gameType: created.gameType,
          hostId: created.hostId,
          hostName: user.fullName,
          guestId: created.guestId,
          guestName: null,
          sharingRoomCode: created.sharingRoomCode,
          status: created.status,
          hostScore: created.hostScore,
          guestScore: created.guestScore,
          state: initialState,
        },
      });
    } catch (error) {
      console.error('Create game room error:', error);
      res.status(500).json({ error: 'Unable to create game room.' });
    }
  });

  router.post('/games/invitations/:id/respond', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const invId = Number(req.params['id']);
      const accept = Boolean(req.body?.accept);
      const [invite] = await db
        .select()
        .from(gameInvitations)
        .where(and(eq(gameInvitations.id, invId), eq(gameInvitations.toUserId, user.id)));

      if (!invite) {
        res.status(404).json({ error: 'Invitation not found.' });
        return;
      }

      const nextStatus = accept ? 'accepted' : 'rejected';
      await db
        .update(gameInvitations)
        .set({ status: nextStatus })
        .where(eq(gameInvitations.id, invite.id));

      if (accept) {
        await db
          .update(gameRooms)
          .set({ guestId: user.id, status: 'playing', updatedAt: new Date() })
          .where(eq(gameRooms.roomCode, invite.roomCode));
      }

      res.json({ ok: true, status: nextStatus, roomCode: invite.roomCode });
    } catch (error) {
      console.error('Invitation response error:', error);
      res.status(500).json({ error: 'Unable to respond to invitation.' });
    }
  });

  // --- SETTINGS, ACCOUNT, SECURITY, NOTIFICATIONS ---

  router.get('/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      await ensureUserSettings(user.id);
      const [settings] = await db
        .select()
        .from(userSettings)
        .where(eq(userSettings.userId, user.id));
      res.json({ settings });
    } catch (error) {
      console.error('Get settings error:', error);
      res.status(500).json({ error: 'Unable to load settings.' });
    }
  });

  router.patch('/settings', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      await ensureUserSettings(user.id);
      const body = req.body ?? {};
      const allowedFields: Record<string, unknown> = { updatedAt: new Date() };

      const boolFields = [
        'autoGameInvite',
        'gameWhileTransfer',
        'autoResumeTransfer',
        'showDualStatus',
        'notifyFileReceived',
        'notifyTransferCompleted',
        'notifyTransferInterrupted',
        'notifyGameInvitation',
        'notifyGameResults',
        'requirePinConfirmation',
        'allowRelayFallback',
      ] as const;

      for (const f of boolFields) {
        if (typeof body[f] === 'boolean') allowedFields[f] = body[f];
      }

      if (['balanced', 'transfer_first', 'gaming_first'].includes(body.transferPriority)) {
        allowedFields.transferPriority = body.transferPriority;
      }
      if (['light', 'dark', 'system'].includes(body.themeMode)) {
        allowedFields.themeMode = body.themeMode;
      }
      if (['blue', 'purple', 'cyan'].includes(body.accentColor)) {
        allowedFields.accentColor = body.accentColor;
      }

      const [updated] = await db
        .update(userSettings)
        .set(allowedFields)
        .where(eq(userSettings.userId, user.id))
        .returning();

      res.json({ settings: updated });
    } catch (error) {
      console.error('Update settings error:', error);
      res.status(500).json({ error: 'Unable to save settings.' });
    }
  });

  router.patch('/account/profile', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { fullName, email, mobileNumber } = req.body ?? {};

      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (typeof fullName === 'string' && fullName.trim().length >= 2) {
        updates.fullName = fullName.trim();
      }
      if (typeof email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
        const cleanEmail = email.trim().toLowerCase();
        if (cleanEmail !== user.email) {
          const dup = await db.select({ id: users.id }).from(users).where(eq(users.email, cleanEmail));
          if (dup.length > 0) {
            res.status(409).json({ error: 'Email is already in use by another account.' });
            return;
          }
          updates.email = cleanEmail;
        }
      }
      if (typeof mobileNumber === 'string') {
        updates.mobileNumber = mobileNumber.trim() || null;
      }

      const [updated] = await db.update(users).set(updates).where(eq(users.id, user.id)).returning();
      res.json({
        user: {
          id: updated.id,
          uid: updated.uid,
          fullName: updated.fullName,
          email: updated.email,
          mobileNumber: updated.mobileNumber,
          avatarUrl: updated.avatarUrl,
          createdAt: updated.createdAt.toISOString(),
        },
      });
    } catch (error) {
      console.error('Profile update error:', error);
      res.status(500).json({ error: 'Unable to update profile.' });
    }
  });

  router.patch('/account/password', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const { currentPassword, newPassword, confirmPassword } = req.body ?? {};
      if (typeof newPassword !== 'string' || newPassword.length < 8) {
        res.status(400).json({ error: 'New password must be at least 8 characters.' });
        return;
      }
      if (newPassword !== confirmPassword) {
        res.status(400).json({ error: 'New passwords do not match.' });
        return;
      }

      const [dbUser] = await db.select().from(users).where(eq(users.id, user.id));
      if (dbUser.passwordHash) {
        if (typeof currentPassword !== 'string' || !(await verifyPassword(currentPassword, dbUser.passwordHash))) {
          res.status(401).json({ error: 'Current password is incorrect.' });
          return;
        }
      }

      const nextHash = await hashPassword(newPassword);
      await db
        .update(users)
        .set({ passwordHash: nextHash, updatedAt: new Date() })
        .where(eq(users.id, user.id));

      res.json({ ok: true, message: 'Password updated successfully.' });
    } catch (error) {
      console.error('Password change error:', error);
      res.status(500).json({ error: 'Unable to update password.' });
    }
  });

  router.get('/security/devices-sessions', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const userDevices = await db
        .select()
        .from(devices)
        .where(eq(devices.userId, user.id))
        .orderBy(desc(devices.lastActiveAt))
        .limit(12);

      const userSessions = await db
        .select()
        .from(sessions)
        .where(and(eq(sessions.userId, user.id), isNull(sessions.revokedAt)))
        .orderBy(desc(sessions.createdAt))
        .limit(12);

      res.json({
        devices: userDevices,
        sessions: userSessions,
        currentTokenId: user.tokenId || null,
      });
    } catch (error) {
      console.error('Devices/sessions error:', error);
      res.status(500).json({ error: 'Unable to load devices and sessions.' });
    }
  });

  router.delete('/security/sessions/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const sessionId = Number(req.params['id']);
      await db
        .update(sessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(sessions.id, sessionId), eq(sessions.userId, user.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Revoke session error:', error);
      res.status(500).json({ error: 'Unable to revoke session.' });
    }
  });

  router.patch('/security/devices/:id', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const deviceId = Number(req.params['id']);
      const isTrusted = Boolean(req.body?.isTrusted);
      await db
        .update(devices)
        .set({ isTrusted })
        .where(and(eq(devices.id, deviceId), eq(devices.userId, user.id)));
      res.json({ ok: true });
    } catch (error) {
      console.error('Device update error:', error);
      res.status(500).json({ error: 'Unable to update device trust.' });
    }
  });

  router.get('/notifications', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      const rows = await db
        .select()
        .from(notifications)
        .where(eq(notifications.userId, user.id))
        .orderBy(desc(notifications.createdAt))
        .limit(30);
      res.json({ notifications: rows });
    } catch (error) {
      console.error('Notifications error:', error);
      res.status(500).json({ error: 'Unable to load notifications.' });
    }
  });

  router.patch('/notifications/read-all', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.authUser!;
      await db
        .update(notifications)
        .set({ isRead: true })
        .where(eq(notifications.userId, user.id));
      res.json({ ok: true });
    } catch (error) {
      console.error('Mark notifications error:', error);
      res.status(500).json({ error: 'Unable to mark notifications read.' });
    }
  });

  return router;
}
