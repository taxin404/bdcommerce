import { describe, expect, it } from 'vitest';
import { R2_TIMEOUT_MS, TimeoutError, withR2Timeout, withTimeout } from '../../src/lib/timeout';

describe('withTimeout', () => {
  it('passes through a fast result', async () => {
    await expect(withTimeout(Promise.resolve('ok'), 100, 'test')).resolves.toBe('ok');
  });

  it('rejects a hanging promise with TimeoutError', async () => {
    await expect(withTimeout(new Promise(() => undefined), 5, 'slow test')).rejects.toEqual(
      expect.objectContaining({ name: 'TimeoutError' }),
    );

    await expect(withTimeout(new Promise(() => undefined), 5, 'slow test')).rejects.toBeInstanceOf(
      TimeoutError,
    );
  });

  it('keeps the original rejection', async () => {
    await expect(withTimeout(Promise.reject(new Error('boom')), 100)).rejects.toThrow('boom');
  });

  it('uses a five-second R2 budget', async () => {
    expect(R2_TIMEOUT_MS).toBe(5_000);
    await expect(withR2Timeout(Promise.resolve(1), 'R2 test')).resolves.toBe(1);
  });
});
