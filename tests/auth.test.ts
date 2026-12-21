import { describe, expect, it } from 'vitest';
import { hashPassword, signAppJwt, verifyAppJwt, verifyPassword } from '../src/server/auth.ts';

describe('Authentication & JWT Security', () => {
  it('hashes and verifies user passwords with bcrypt', async () => {
    const hash = await hashPassword('StrongPass!2026');
    expect(hash).not.toBe('StrongPass!2026');
    expect(await verifyPassword('StrongPass!2026', hash)).toBe(true);
    expect(await verifyPassword('WrongPass', hash)).toBe(false);
  });

  it('signs and verifies JWT payloads and rejects tampered tokens', () => {
    const token = signAppJwt({
      userId: 7,
      uid: 'sp_test_uid',
      email: 'player@shareplay.app',
      tokenId: 'tok_123',
    });

    const decoded = verifyAppJwt(token);
    expect(decoded).not.toBeNull();
    expect(decoded?.userId).toBe(7);
    expect(decoded?.email).toBe('player@shareplay.app');

    expect(verifyAppJwt(`${token}tampered`)).toBeNull();
  });
});
