import { sleep } from 'k6';
import { createClient, productSlug } from './lib/http.js';
import { targetBaseUrl } from './lib/target.js';

const BASE = targetBaseUrl();
const client = createClient('browse');

export const options = {
  scenarios: {
    browse: {
      executor: 'ramping-vus',
      startVUs: 0,
      stages: [
        { duration: '10s', target: 50 },
        { duration: '90s', target: 50 },
        { duration: '10s', target: 0 },
      ],
      gracefulRampDown: '5s',
    },
  },
  thresholds: {
    'http_req_failed{scenario:browse}': ['rate<0.01'],
    browse_duration: ['p(95)<800', 'p(99)<1500'],
  },
};

export default function () {
  client.get(BASE, '/', { tags: { name: 'home' } });
  sleep(0.5 + Math.random());

  client.get(BASE, '/shop', { tags: { name: 'shop' } });
  sleep(0.5 + Math.random());

  const slug = productSlug(1 + Math.floor(Math.random() * 30));
  client.get(BASE, `/p/${slug}`, { tags: { name: 'product' } });
  sleep(0.5 + Math.random());

  const lang = Math.random() < 0.5 ? 'bn' : 'en';
  client.get(BASE, `/?lang=${lang}`, { tags: { name: 'language-toggle' } });
  sleep(1 + Math.random() * 2);
}

export function handleSummary(data) {
  return {
    'loadtest/results/browse.json': JSON.stringify(data),
  };
}
