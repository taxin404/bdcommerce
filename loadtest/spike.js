import { sleep } from 'k6';
import {
  cartBody,
  checkoutBody,
  createClient,
  phoneFor,
  productSlug,
  runKey,
} from './lib/http.js';
import { targetBaseUrl } from './lib/target.js';

const BASE = targetBaseUrl();
const client = createClient('spike');

export const options = {
  scenarios: {
    spike: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '60s', target: 1000 },
        { duration: '60s', target: 1000 },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '10s',
    },
  },
  thresholds: {
    spike_duration: ['p(95)<800', 'p(99)<3000'],
  },
};

export default function () {
  const roll = Math.random();

  if (roll < 0.9) {
    const page = Math.random();
    if (page < 0.34) {
      client.get(BASE, '/', { tags: { name: 'spike-home' } });
    } else if (page < 0.67) {
      client.get(BASE, '/shop', { tags: { name: 'spike-shop' } });
    } else {
      const slug = productSlug(1 + Math.floor(Math.random() * 300));
      client.get(BASE, `/p/${slug}`, { tags: { name: 'spike-product' } });
    }
  } else if (roll < 0.99) {
    client.postJson(BASE, '/api/cart/price', cartBody(), {
      tags: { name: 'spike-cart-price' },
    });
  } else {
    const sequence = __VU * 100003 + __ITER;
    client.postJson(
      BASE,
      '/api/checkout',
      checkoutBody({
        key: runKey('spike', __VU, __ITER),
        phone: phoneFor(sequence),
        productId: 302,
        variantId: 3021,
      }),
      { tags: { name: 'spike-checkout' } },
    );
  }

  sleep(2 + Math.random() * 2);
}

export function handleSummary(data) {
  return {
    'loadtest/results/spike.json': JSON.stringify(data),
  };
}
