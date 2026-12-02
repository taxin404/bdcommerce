/**
 * A stable identity for a D1 binding.
 *
 * `countCalls`/`countRoundTrips` wrap `env.DB` in a fresh Proxy for every
 * request. A cache keyed directly on the proxy therefore never hits. The
 * wrappers expose their target through this symbol so caches and invalidations
 * can agree on the underlying binding.
 */
export const D1_RAW = Symbol.for('bdcommerce.d1.raw');

export function d1Identity(value: object): object {
  const raw = (value as unknown as { [key: symbol]: object | undefined })[D1_RAW];
  return raw ?? value;
}
