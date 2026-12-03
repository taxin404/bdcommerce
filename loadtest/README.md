# Load tests (Phase 10A)

k6 scenarios for the throwaway `bdcommerce-ci-*` deployment. These scripts are
deliberately not general-purpose: they refuse any target that is not a
`https://bdcommerce-ci-*.workers.dev` origin.

## Safety rules

- `k6` must already be on `PATH` (the measured run used v1.4.2). The repo does
  not bundle or install it.
- Run only against a throwaway Worker whose name starts with `bdcommerce-ci-`.
- Never run these scripts against `bdcommerce-test`, a customer shop, or the
  production `bdcommerce` Worker.
- `BASE_URL` is required and is validated in each script's init context. The
  allowlist accepts only `https://bdcommerce-ci-<name>[.<account>].workers.dev`
  with no port, path, query, fragment, or credentials.
- Do not run a scenario twice for better numbers. Each report is a single run.

## Throwaway resources

The local, git-ignored `wrangler.ci.jsonc` uses:

| Resource | Name |
|---|---|
| Worker A | `bdcommerce-ci-load` |
| Worker B (data-sharing test) | `bdcommerce-ci-load-b` |
| D1 | `bdcommerce-ci-load-db` |
| R2 | `bdcommerce-ci-load-images` |

All names start with `bdcommerce-ci-`; no account or resource IDs are stored in
the file.

Create the git-ignored `wrangler.ci.jsonc` from this template (replace the
passphrase with a throwaway value; never reuse a real secret):

```jsonc
{
  "$schema": "node_modules/wrangler/config-schema.json",
  "name": "bdcommerce-ci-load",
  "main": "./dist/server/entry.mjs",
  "compatibility_date": "2026-11-23",
  "compatibility_flags": ["nodejs_compat"],
  "no_bundle": true,
  "rules": [{ "type": "ESModule", "globs": ["**/*.js", "**/*.mjs"] }],
  "assets": { "binding": "ASSETS", "directory": "./dist/client" },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "bdcommerce-ci-load-db",
      "migrations_dir": "migrations"
    }
  ],
  "r2_buckets": [
    { "binding": "IMAGES", "bucket_name": "bdcommerce-ci-load-images" }
  ],
  "vars": { "ADMIN_PASSPHRASE": "<random throwaway passphrase>" }
}
```

## Build, deploy, migrate, seed

```bash
pnpm build
npx wrangler deploy --config wrangler.ci.jsonc
npx wrangler d1 migrations apply DB --remote --config wrangler.ci.jsonc
node loadtest/seed/generate.mjs
npx wrangler d1 execute bdcommerce-ci-load-db --remote \
  --file loadtest/.tmp/seed.sql --config wrangler.ci.jsonc
```

The generated catalog has 300 ordinary products (two variants each), ten
categories, and four special products:

| Slug | Product ID | Variant ID | Stock |
|---|---:|---:|---:|
| `ci-race-stock-5` | 301 | 3011 | 5 |
| `ci-idem-stock-100` | 302 | 3021 | 100 |
| `ci-safe-a-stock-5` | 303 | 3031 | 5 |
| `ci-safe-b-stock-5` | 304 | 3041 | 5 |

Product images are placeholder keys. k6 requests HTML and API responses only, so
`/img/*` traffic is not part of these results.

## Scenarios

```bash
mkdir -p loadtest/results
export BASE_URL='https://bdcommerce-ci-load.<account>.workers.dev'
export RUN_ID="p10a-$(date -u +%Y%m%dT%H%M%SZ)"

k6 run -e BASE_URL="$BASE_URL" -e RUN_ID="$RUN_ID" loadtest/browse.js
k6 run -e BASE_URL="$BASE_URL" -e RUN_ID="$RUN_ID" loadtest/spike.js
k6 run -e BASE_URL="$BASE_URL" -e RUN_ID="$RUN_ID" loadtest/checkout-race.js
k6 run -e BASE_URL="$BASE_URL" -e RUN_ID="$RUN_ID" loadtest/cache.js

node loadtest/report.mjs
```

- `browse.js` — 50 VUs for 110 s: home, shop, product, language toggle.
- `spike.js` — 0→1,000 VUs in 60 s, hold 60 s, 10 s down. Each iteration is
  90% one browsing page, 9% `POST /api/cart/price`, 1% `POST /api/checkout`.
- `checkout-race.js` — 50 concurrent unique checkouts for stock 5; then two
  separate stock-5 products with 25 concurrent unique checkouts each, 70 s
  apart; then 20 concurrent requests with one repeated idempotency key.
- `cache.js` — 100 VUs for 60 s on home/shop/product, counting `X-Bd-Cache`.

Every script writes a k6 summary JSON to `loadtest/results/`. The summary
includes per-scenario request counts, latency trends, status-code counters, and
cache-state counters. `loadtest/report.mjs` turns those into a markdown table.

> **Run order matters.** The spike intentionally creates orders and can exhaust
> the per-IP 24-hour fraud counter before `checkout-race.js` starts. If the race
> returns only 429s, delete only the spike-created orders and restore the test
> variant before the race. Run these statements only against the throwaway
> database, never a shop database:
>
> ```sql
> DELETE FROM order_events
>  WHERE order_id IN (SELECT id FROM orders WHERE idempotency_key LIKE 'spike-%');
> DELETE FROM order_items
>  WHERE order_id IN (SELECT id FROM orders WHERE idempotency_key LIKE 'spike-%');
> DELETE FROM orders WHERE idempotency_key LIKE 'spike-%';
> UPDATE variants SET stock = 100 WHERE id = 3021;
> ```
>
> Do not weaken the fraud rules. `checkout-race.js` also asserts the expected
> outcome counts (5×201 + 45×409 for race50, 5×201 + 20×409 for each safe race,
> and 1×201 + 19×200 for idem), so an all-429 run fails instead of looking
> successful.

## Measured run (2026-12-03, Bangladesh connection)

The single main run used 40,968 Worker requests, 230,260 D1 rows read, 1,800
rows written, and 0 Worker errors. CPU was p50 0.743 ms / p99 9.184 ms. Browse
was p50 17.7 ms / p95 247.0 ms; spike was p50 19.9 ms / p95 249.1 ms; cache was
p50 14.6 ms / p95 247.9 ms. The workers.dev memory cache measured 89.0% HIT in
the cache scenario (5,112 HIT / 632 MISS).

The corrected checkout race produced exactly 5 orders and stock 0 for each
stock-5 product (`45×409` for the 50-VU product), and exactly 1 order for 20
concurrent requests using one idempotency key (`19×200` existing). The detailed
numbers and extrapolation are in `doc/DECISIONS.md`.

k6 v1.4.2's summary does not emit p99 even with a p99 threshold. The main-run
p99 in the report is sampled from `wrangler tail` (2%); the race p99 is bounded
by the observed maximum. The exact p99 gap is recorded in `doc/BACKLOG.md`.

## Verification after the checkout race

Run SELECT statements only, against the throwaway database:

```sql
SELECT p.slug, v.id AS variant_id, v.stock,
       (SELECT COUNT(*) FROM orders o JOIN order_items i ON i.order_id = o.id
         WHERE i.variant_id = v.id) AS orders
  FROM products p JOIN variants v ON v.product_id = p.id
 WHERE p.slug IN ('ci-race-stock-5','ci-safe-a-stock-5','ci-safe-b-stock-5')
 ORDER BY p.slug;

SELECT COUNT(*) AS idem_orders
  FROM orders WHERE idempotency_key LIKE 'idem-%';

SELECT idempotency_key, COUNT(*) AS n
  FROM orders WHERE idempotency_key IS NOT NULL
 GROUP BY idempotency_key HAVING n > 1;
```

The expected result is: each stock-5 product has at most 5 orders and stock 0
when it had enough admitted requests; `idem_orders` is 1; the duplicate-key
query returns no rows.

## Metrics

- Latency and status/cache mixes come from the k6 summaries.
- Worker requests and CPU time come from the Cloudflare GraphQL
  `workersInvocationsAdaptive` dataset filtered to `bdcommerce-ci-load`, or
  from `wrangler tail --format json` when GraphQL is unavailable.
- D1 rows read/written come from `d1AnalyticsAdaptiveGroups` filtered to
  `bdcommerce-ci-load-db`, cross-checked with `wrangler d1 execute --json` meta.
- Latency is measured from the owner's Bangladesh connection.
- Free-plan daily limits are shared by the whole Cloudflare account, not per
  Worker or per database.

## Data-sharing test (Worker B)

Deploy a second Worker with the same D1/R2 names:

```bash
npx wrangler deploy --config wrangler.ci.jsonc --name bdcommerce-ci-load-b
```

Then check that B serves a product seeded through A and serves an R2 object
uploaded to the shared bucket. If B returns A's data, two Workers in one
account do not isolate their data by name; each shop needs its own database and
bucket.

## Cleanup

```bash
npx wrangler delete bdcommerce-ci-load --force
npx wrangler delete bdcommerce-ci-load-b --force
npx wrangler d1 delete bdcommerce-ci-load-db --skip-confirmation
npx wrangler r2 object delete bdcommerce-ci-load-images/products/1/ci-shared-marker-thumb.webp --remote -y
npx wrangler r2 bucket delete bdcommerce-ci-load-images
rm -f wrangler.ci.jsonc
rm -rf loadtest/.tmp loadtest/results
```

The R2 bucket must be empty before `r2 bucket delete`; the marker delete above
is the cleanup for the data-sharing test. If anything else was uploaded, delete
those objects first (or empty the bucket in the dashboard).

Confirm with `npx wrangler d1 list`, `npx wrangler r2 bucket list`, and
per-Worker `npx wrangler deployments list --name ...`.
