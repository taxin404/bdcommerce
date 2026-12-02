/**
 * A small timeout wrapper for external calls that do not accept an
 * `AbortSignal` (notably R2 binding methods). Timers are cleared so a fast
 * response does not leave work behind.
 */

export class TimeoutError extends Error {
  constructor(label: string, timeoutMs: number) {
    super(`${label} timed out after ${timeoutMs}ms`);
    this.name = 'TimeoutError';
  }
}

export function withTimeout<T>(
  operation: Promise<T>,
  timeoutMs: number,
  label = 'operation',
): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new TimeoutError(label, timeoutMs)), timeoutMs);
    operation.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error: unknown) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

export const R2_TIMEOUT_MS = 5_000;

/** R2 bindings have no abort signal, so cap every storage call at 5 seconds. */
export function withR2Timeout<T>(
  operation: Promise<T>,
  label = 'R2 request',
): Promise<T> {
  return withTimeout(operation, R2_TIMEOUT_MS, label);
}
