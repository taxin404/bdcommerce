#!/usr/bin/env node
// Reads the k6 summary JSON files written by loadtest/*.js and prints a
// markdown report with per-scenario latency, status mix, and cache states.
import { readFileSync, existsSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const files = process.argv.slice(2);
const inputs =
  files.length > 0
    ? files
    : ['browse', 'spike', 'checkout-race', 'cache'].map((name) =>
        join(ROOT, 'loadtest', 'results', `${name}.json`),
      );

const SCENARIOS = {
  browse: ['browse'],
  spike: ['spike'],
  'checkout-race': ['race50', 'safeA', 'safeB', 'idem'],
  cache: ['cache'],
};

function num(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function fmt(value, suffix = '') {
  if (value === null) return 'n/a';
  return `${value.toFixed(1)}${suffix}`;
}

function metric(data, name) {
  return data.metrics?.[name]?.values ?? null;
}

function p(values, quantile) {
  return values ? num(values[`p(${quantile})`]) : null;
}

function median(values) {
  return values ? num(values.med) : null;
}

function statusMix(data, prefix) {
  const counts = {};
  for (const [name, value] of Object.entries(data.metrics ?? {})) {
    const match = name.match(new RegExp(`^${prefix}_status_(\\d+|other)$`));
    if (!match) continue;
    const count = num(value.values?.count);
    if (count && count > 0) counts[match[1]] = count;
  }
  return counts;
}

function cacheMix(data, prefix) {
  const counts = {};
  for (const state of ['hit', 'stale', 'miss', 'none']) {
    const count = num(data.metrics?.[`${prefix}_cache_${state}`]?.values?.count);
    if (count && count > 0) counts[state.toUpperCase()] = count;
  }
  return counts;
}

console.log('| Scenario | Requests | p50 ms | p95 ms | p99 ms | Non-2xx | Status mix | Cache mix |');
console.log('|---|---:|---:|---:|---:|---:|---|---|');

for (const input of inputs) {
  const path = resolve(input);
  if (!existsSync(path)) {
    console.error(`Missing ${path}`);
    process.exitCode = 1;
    continue;
  }
  const data = JSON.parse(readFileSync(path, 'utf8'));
  const base = basename(path).replace(/\.json$/, '');
  for (const scenario of SCENARIOS[base] ?? [base]) {
    const requests = num(metric(data, `${scenario}_requests`)?.count) ?? 0;
    const duration = metric(data, `${scenario}_duration`);
    const status = statusMix(data, scenario);
    const cache = cacheMix(data, scenario);
    const ok = Object.entries(status)
      .filter(([code]) => /^2\d\d$/.test(code))
      .reduce((sum, [, count]) => sum + count, 0);
    const errors = requests > 0 ? ((requests - ok) / requests) * 100 : null;
    console.log(
      `| ${scenario} | ${requests} | ${fmt(median(duration))} | ${fmt(p(duration, 95))} | ${fmt(p(duration, 99))} | ${fmt(errors, '%')} | ${Object.entries(status)
        .map(([code, count]) => `${code}:${count}`)
        .join(', ') || 'n/a'} | ${Object.entries(cache)
        .map(([state, count]) => `${state}:${count}`)
        .join(', ') || 'n/a'} |`,
    );
    void ok;
  }
}
