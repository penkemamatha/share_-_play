import crypto from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import type { NextFunction, Request, Response } from 'express';
import { eq, and, isNull } from 'drizzle-orm';
import { adminAuth } from '../lib/firebase-admin.ts';
import { db } from '../db/index.ts';
import { sessions, users, userSettings } from '../db/schema.ts';

const EPHEMERAL_JWT_SECRET = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  const configured = process.env['JWT_SECRET'];
  return configured && configured.trim().length >= 16 ? configured : EPHEMERAL_JWT_SECRET;
}

export interface JwtPayload {
  userId: number;
  uid: string;
  email: string;
  tokenId: string;
}

export interface AuthenticatedUser {
  id: number;
  uid: string;
  email: string;
  fullName: string;
  mobileNumber: string | null;
  avatarUrl: string | null;
  tokenId?: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
  authViaCookie?: boolean;
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function signAppJwt(payload: JwtPayload): string {
  return jwt.sign(payload, getJwtSecret(), { expiresIn: '7d' });
}

export function verifyAppJwt(token: string): JwtPayload | null {
  try {
    const decoded = jwt.verify(token, getJwtSecret());
    if (typeof decoded === 'string' || !decoded) return null;
    const p = decoded as JwtPayload;
    if (!p.userId || !p.uid || !p.tokenId) return null;
    return p;
  } catch {
    return null;
  }
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const parts = cookieHeader.split(';');
  for (const part of parts) {
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    if (key === name) {
      return decodeURIComponent(part.slice(eqIdx + 1).trim());
    }
  }
  return null;
}

export function setSessionCookie(res: Response, token: string): void {
  res.cookie('sp_session', token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 7 * 24 * 60 * 60 * 1000,
    path: '/',
  });
}

export function clearSessionCookie(res: Response): void {
  res.clearCookie('sp_session', {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export async function ensureUserSettings(userId: number) {
  await db
    .insert(userSettings)
    .values({ userId })
    .onConflictDoNothing({ target: userSettings.userId });
}

export async function syncFirebaseUser(uid: string, email: string, fullName?: string, avatarUrl?: string) {
  const safeName = fullName && fullName.trim().length > 0 ? fullName.trim() : email.split('@')[0] || 'Player';
  const result = await db
    .insert(users)
    .values({
      uid,
      email: email.toLowerCase(),
      fullName: safeName,
      avatarUrl: avatarUrl || null,
    })
    .onConflictDoUpdate({
      target: users.uid,
      set: {
        email: email.toLowerCase(),
        updatedAt: new Date(),
      },
    })
    .returning();

  const user = result[0];
  await ensureUserSettings(user.id);
  return user;
}

export async function authenticateToken(token: string): Promise<AuthenticatedUser | null> {
  // 1. Check custom JWT issued by SHARE & PLAY
  const jwtPayload = verifyAppJwt(token);
  if (jwtPayload) {
    const [sessionRow] = await db
      .select()
      .from(sessions)
      .where(and(eq(sessions.tokenId, jwtPayload.tokenId), isNull(sessions.revokedAt)));

    if (!sessionRow || sessionRow.expiresAt.getTime() < Date.now()) {
      return null;
    }

    const [userRow] = await db.select().from(users).where(eq(users.id, jwtPayload.userId));
    if (!userRow) return null;

    return {
      id: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      fullName: userRow.fullName,
      mobileNumber: userRow.mobileNumber,
      avatarUrl: userRow.avatarUrl,
      tokenId: jwtPayload.tokenId,
    };
  }

  // 2. Fallback to Firebase ID Token verification
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? `${decoded.uid}@firebase.local`;
    const userRow = await syncFirebaseUser(
      decoded.uid,
      email,
      decoded.name,
      decoded.picture
    );
    return {
      id: userRow.id,
      uid: userRow.uid,
      email: userRow.email,
      fullName: userRow.fullName,
      mobileNumber: userRow.mobileNumber,
      avatarUrl: userRow.avatarUrl,
    };
  } catch {
    return null;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
): Promise<void> => {
  try {
    const authHeader = req.headers.authorization;
    let token: string | null = null;
    let viaCookie = false;

    if (authHeader && authHeader.startsWith('Bearer ')) {
      token = authHeader.slice('Bearer '.length).trim();
    } else {
      token = parseCookieHeader(req.headers.cookie, 'sp_session');
      viaCookie = Boolean(token);
    }

    if (!token) {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
      return;
    }

    if (viaCookie && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase())) {
      const hasCustomHeader = req.headers['x-requested-with'] === 'ShareAndPlay';
      const origin = req.headers.origin;
      const host = req.headers['x-forwarded-host'] || req.headers.host;
      let originMatchesHost = false;
      if (origin && host) {
        try {
          originMatchesHost = new URL(origin).host === host;
        } catch {
          originMatchesHost = false;
        }
      }
      if (!hasCustomHeader && !originMatchesHost) {
        res.status(403).json({ error: 'Cross-site request validation failed.' });
        return;
      }
    }

    const user = await authenticateToken(token);
    if (!user) {
      res.status(401).json({ error: 'Session expired or invalid token.' });
      return;
    }

    req.authUser = user;
    req.authViaCookie = viaCookie;
    next();
  } catch (error) {
    console.error('Authentication error:', error);
    res.status(401).json({ error: 'Unable to authenticate request.' });
  }
};
