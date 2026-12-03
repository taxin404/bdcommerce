import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCustomerToken,
  readCustomerSession,
  verifyCustomerToken,
} from '../../src/lib/customer-auth';

const passphrase = 'test-passphrase-at-least-16';

afterEach(() => {
  vi.useRealTimers();
});

describe('customer session token', () => {
  it('verifies a signed session and rejects tampering', async () => {
    const token = await createCustomerToken({
      passphrase,
      session: { id: 7, email: 'a@example.com', name: 'A' },
      now: Date.UTC(2026, 0, 1),
    });
    const session = await verifyCustomerToken({
      passphrase,
      token,
      now: Date.UTC(2026, 0, 2),
    });
    expect(session).toMatchObject({ id: 7, email: 'a@example.com', name: 'A' });
    expect(await verifyCustomerToken({ passphrase, token: `${token}x` })).toBeNull();
    expect(await verifyCustomerToken({ passphrase: 'other', token })).toBeNull();
  });

  it('expires and reads the cookie from a request', async () => {
    const token = await createCustomerToken({
      passphrase,
      session: { id: 7, email: 'a@example.com', name: null },
      now: Date.now(),
    });
    expect(
      await verifyCustomerToken({
        passphrase,
        token,
        now: Date.now() + 31 * 24 * 60 * 60 * 1000,
      }),
    ).toBeNull();

    const request = new Request('https://shop.example/account', {
      headers: { cookie: `bd_customer=${token}` },
    });
    expect(await readCustomerSession(request, { ADMIN_PASSPHRASE: passphrase })).toMatchObject({
      id: 7,
    });
  });
});
