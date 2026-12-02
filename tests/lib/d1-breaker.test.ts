import { beforeEach, describe, expect, it } from 'vitest';
import {
  D1_BREAKER_MS,
  isD1CircuitOpen,
  openD1Circuit,
  resetD1CircuitForTests,
  shouldSimulateD1Failure,
} from '../../src/lib/d1-breaker';

describe('D1 circuit breaker', () => {
  beforeEach(() => resetD1CircuitForTests());

  it('opens for 30 seconds and closes by itself', () => {
    openD1Circuit(1_000);
    expect(isD1CircuitOpen(1_001)).toBe(true);
    expect(isD1CircuitOpen(1_000 + D1_BREAKER_MS - 1)).toBe(true);
    expect(isD1CircuitOpen(1_000 + D1_BREAKER_MS)).toBe(false);
  });

  it('reopens the window on a fresh failure', () => {
    openD1Circuit(1_000);
    openD1Circuit(20_000);
    expect(isD1CircuitOpen(45_000)).toBe(true);
    expect(isD1CircuitOpen(50_000)).toBe(false);
  });
});

describe('simulated D1 failure', () => {
  it('is honoured only in development', () => {
    expect(shouldSimulateD1Failure({ SIMULATE_D1_FAILURE: '1' }, true)).toBe(true);
    expect(shouldSimulateD1Failure({ SIMULATE_D1_FAILURE: '1' }, false)).toBe(false);
    expect(shouldSimulateD1Failure({ SIMULATE_D1_FAILURE: 'true' }, true)).toBe(false);
    expect(shouldSimulateD1Failure({}, true)).toBe(false);
  });
});
