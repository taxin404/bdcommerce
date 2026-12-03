import http from 'k6/http';
import { Counter, Trend } from 'k6/metrics';

const STATUS_CODES = [200, 201, 204, 304, 400, 403, 404, 409, 429, 500, 503];

function headerValue(res, name) {
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(res.headers)) {
    if (key.toLowerCase() === target) return value;
  }
  return undefined;
}

/**
 * Creates per-scenario metrics. Call once in the init context of each script.
 * Per-scenario counters keep the end-of-test summary useful without parsing
 * a second, very large tagged JSON output.
 */
export function createClient(prefix) {
  const requests = new Counter(`${prefix}_requests`);
  const duration = new Trend(`${prefix}_duration`, true);
  const status = {};
  for (const code of STATUS_CODES) {
    status[code] = new Counter(`${prefix}_status_${code}`);
  }
  const otherStatus = new Counter(`${prefix}_status_other`);
  const cacheHit = new Counter(`${prefix}_cache_hit`);
  const cacheStale = new Counter(`${prefix}_cache_stale`);
  const cacheMiss = new Counter(`${prefix}_cache_miss`);
  const cacheNone = new Counter(`${prefix}_cache_none`);

  function record(res) {
    requests.add(1);
    duration.add(res.timings.duration);

    const code = String(res.status);
    const codeCounter = status[code] || otherStatus;
    codeCounter.add(1);

    const state = headerValue(res, 'x-bd-cache');
    if (state === 'HIT') cacheHit.add(1);
    else if (state === 'STALE') cacheStale.add(1);
    else if (state === 'MISS') cacheMiss.add(1);
    else cacheNone.add(1);

    return res;
  }

  function get(base, path, params = {}) {
    const tags = { name: path, ...(params.tags || {}) };
    return record(http.get(`${base}${path}`, { ...params, tags }));
  }

  function postJson(base, path, body, params = {}) {
    const tags = { name: path, ...(params.tags || {}) };
    return record(
      http.post(`${base}${path}`, JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
        ...params,
        tags,
      }),
    );
  }

  return { get, postJson };
}

export function runId() {
  return typeof __ENV !== 'undefined' && __ENV.RUN_ID ? __ENV.RUN_ID : 'p10a';
}

export function runKey(prefix, ...parts) {
  return [prefix, runId(), ...parts]
    .join('-')
    .replace(/[^A-Za-z0-9_-]/g, '')
    .slice(0, 90);
}

export function phoneFor(n) {
  const digits = String(Math.abs(Math.trunc(n)) % 100000000).padStart(8, '0');
  return `017${digits}`;
}

export function cartBody() {
  return {
    items: [
      { product_id: 1, variant_id: 11, qty: 1 },
      { product_id: 2, variant_id: 21, qty: 2 },
    ],
    district: 'Dhaka',
  };
}

export function checkoutBody({ key, phone, productId, variantId, qty = 1 }) {
  return {
    idempotency_key: key,
    locale: 'en',
    customer: {
      name: 'CI Load Tester',
      phone,
      division: 'Dhaka',
      district: 'Dhaka',
      upazila: 'Savar',
      address: 'House 1, Road 1, Savar, Dhaka',
    },
    items: [{ product_id: productId, variant_id: variantId, qty }],
    payment_method: 'cod',
  };
}

export function productSlug(n) {
  return `product-${String(n).padStart(4, '0')}`;
}
