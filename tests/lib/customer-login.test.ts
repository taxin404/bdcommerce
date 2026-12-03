import { describe, expect, it } from 'vitest';
import { consumeEmailLoginToken, createEmailLoginToken } from '../../src/lib/customer-login';
import { createTestDb } from '../helpers/d1-sqlite';

describe('email login tokens', () => {
  it('requires both the token and its browser nonce', async () => {
    const db = createTestDb();
    const { token, nonce } = await createEmailLoginToken({
      db: db.db,
      email: 'a@example.com',
    });
    expect(await consumeEmailLoginToken({ db: db.db, token, nonce: 'f'.repeat(64) })).toBeNull();
    expect(await consumeEmailLoginToken({ db: db.db, token, nonce })).toBe('a@example.com');
    db.close();
  });

  it('rejects expired and tampered tokens', async () => {
    const db = createTestDb();
    const now = Date.now();
    const { token, nonce } = await createEmailLoginToken({
      db: db.db,
      email: 'a@example.com',
      now,
    });
    expect(
      await consumeEmailLoginToken({
        db: db.db,
        token: 'a'.repeat(64),
        nonce,
        now,
      }),
    ).toBeNull();
    expect(
      await consumeEmailLoginToken({
        db: db.db,
        token,
        nonce,
        now: now + 16 * 60 * 1000,
      }),
    ).toBeNull();
    db.close();
  });
});
