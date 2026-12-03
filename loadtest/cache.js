import { sleep } from 'k6';
import { createClient, productSlug } from './lib/http.js';
import { targetBaseUrl } from './lib/target.js';

const BASE = targetBaseUrl();
const client = createClient('cache');

export const options = {
  scenarios: {
    cache: {
      executor: 'constant-vus',
      vus: 100,
      duration: '60s',
      gracefulStop: '5s',
    },
  },
  thresholds: {
    cache_duration: ['p(95)<800', 'p(99)<1500'],
  },
};

export default function () {
  const page = Math.random();
  if (page < 0.4) {
    client.get(BASE, '/', { tags: { name: 'cache-home' } });
  } else if (page < 0.8) {
    client.get(BASE, '/shop', { tags: { name: 'cache-shop' } });
  } else {
    const slug = productSlug(1 + Math.floor(Math.random() * 20));
    client.get(BASE, `/p/${slug}`, { tags: { name: 'cache-product' } });
  }
  sleep(0.5 + Math.random());
}

export function handleSummary(data) {
  return {
    'loadtest/results/cache.json': JSON.stringify(data),
  };
}
