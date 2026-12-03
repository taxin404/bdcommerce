/**
 * Per-isolate circuit breaker for D1 outages.
 *
 * After a D1 failure the next 30 seconds of storefront requests are served
 * from the R2 snapshot without touching the database. The breaker then closes
 * by itself, so the very next request can discover that D1 recovered.
 */

export const D1_BREAKER_MS = 30_000;

let openUntil = 0;

export function isD1CircuitOpen(now: number = Date.now()): boolean {
  return now < openUntil;
}

export function openD1Circuit(now: number = Date.now()): void {
  openUntil = now + D1_BREAKER_MS;
}

export function resetD1CircuitForTests(): void {
  openUntil = 0;
}

/**
 * Development-only `SIMULATE_D1_FAILURE=1` switch. The explicit `isDev`
 * parameter exists so a test can prove production never honours the flag.
 */
export function shouldSimulateD1Failure(
  env: { SIMULATE_D1_FAILURE?: string },
  isDev: boolean = Boolean(import.meta.env?.DEV),
): boolean {
  return isDev && env.SIMULATE_D1_FAILURE === '1';
}
