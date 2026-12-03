import {
  checkoutBody,
  createClient,
  phoneFor,
  runKey,
} from './lib/http.js';
import { targetBaseUrl } from './lib/target.js';

const BASE = targetBaseUrl();

// One client per scenario keeps the status mix attributable in the summary.
const race50Client = createClient('race50');
const safeAClient = createClient('safeA');
const safeBClient = createClient('safeB');
const idemClient = createClient('idem');

const RACE = { productId: 301, variantId: 3011 };
const SAFE_A = { productId: 303, variantId: 3031 };
const SAFE_B = { productId: 304, variantId: 3041 };
const IDEM = { productId: 302, variantId: 3021 };

export const options = {
  scenarios: {
    // 50 concurrent unique checkouts for a variant with stock 5. The built-in
    // per-isolate limiter may return 429s; they are reported, never bypassed.
    race50: {
      executor: 'per-vu-iterations',
      vus: 50,
      iterations: 1,
      maxDuration: '60s',
      exec: 'race50',
    },
    // 25 concurrent checkouts is below the 30/min/IP limiter. Two products,
    // 70 s apart, so each stock guard definitely sees contention.
    safeA: {
      executor: 'per-vu-iterations',
      vus: 25,
      iterations: 1,
      maxDuration: '60s',
      startTime: '70s',
      exec: 'safeA',
    },
    safeB: {
      executor: 'per-vu-iterations',
      vus: 25,
      iterations: 1,
      maxDuration: '60s',
      startTime: '140s',
      exec: 'safeB',
    },
    // 20 concurrent requests with one idempotency key and one body.
    idem: {
      executor: 'per-vu-iterations',
      vus: 20,
      iterations: 1,
      maxDuration: '60s',
      startTime: '210s',
      exec: 'idempotency',
    },
  },
  thresholds: {
    race50_duration: ['p(95)<3000', 'p(99)<4000'],
    safeA_duration: ['p(95)<3000', 'p(99)<4000'],
    safeB_duration: ['p(95)<3000', 'p(99)<4000'],
    idem_duration: ['p(95)<3000', 'p(99)<4000'],
    // Assert the expected business outcome, not just latency. A run that is
    // blocked before the stock guard (for example all 429s) fails visibly.
    race50_status_201: ['count==5'],
    race50_status_409: ['count==45'],
    race50_status_429: ['count==0'],
    safeA_status_201: ['count==5'],
    safeA_status_409: ['count==20'],
    safeA_status_429: ['count==0'],
    safeB_status_201: ['count==5'],
    safeB_status_409: ['count==20'],
    safeB_status_429: ['count==0'],
    idem_status_201: ['count==1'],
    idem_status_200: ['count==19'],
    idem_status_409: ['count==0'],
    idem_status_429: ['count==0'],
  },
};

function checkout(client, product, key, phone) {
  client.postJson(
    BASE,
    '/api/checkout',
    checkoutBody({
      key,
      phone,
      productId: product.productId,
      variantId: product.variantId,
    }),
    { tags: { name: 'checkout' } },
  );
}

export function race50() {
  const n = __VU;
  checkout(race50Client, RACE, runKey('race50', n), phoneFor(n));
}

export function safeA() {
  const n = __VU;
  checkout(safeAClient, SAFE_A, runKey('safeA', n), phoneFor(1000 + n));
}

export function safeB() {
  const n = __VU;
  checkout(safeBClient, SAFE_B, runKey('safeB', n), phoneFor(2000 + n));
}

export function idempotency() {
  checkout(
    idemClient,
    IDEM,
    runKey('idem', 'shared'),
    phoneFor(999),
  );
}

export function handleSummary(data) {
  return {
    'loadtest/results/checkout-race.json': JSON.stringify(data),
  };
}
