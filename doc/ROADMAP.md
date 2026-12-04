# Roadmap

Current order of work after Phase 8B: **Phase 9 first**, then the optional 8P and 8C, then Phase 10. Where this file and doc/PLAN.md disagree about the order or scope of the remaining Phases 8P-10, this file wins.
Read it together with doc/BACKLOG.md and doc/DECISIONS.md at the start of every session. Do one item per session.

**Why Phase 9 moved ahead of 8P/8C:** the page cache and snapshot directly reduce free-tier D1 reads and Worker CPU, and the degraded mode protects checkout/browsing during a D1 incident. 8P (UddoktaPay) and 8C (customer accounts) are optional features that add surface area; they should be built on a resilient, measured storefront rather than before it. Phase 10 (load test/packaging) also depends on the Phase 9 cache and CPU baseline.

## Done
Phases 0-8B and fork-and-connect are merged:
- Phase 0 — scaffold: Astro SSR on Workers with Tailwind, Preact, Drizzle, Hono, Vitest, wrangler config, and `/api/health`.
- Phase 1 — D1 schema + migrations, config/settings merge, Bangladesh geo data, and the demo seed.
- Phase 2 — admin passphrase auth, categories, product/variant CRUD, and R2 image uploads.
- Phase 3 — storefront catalog: home/shop/product pages, FTS search, filters, and keyset pagination.
- Phase 4 — cart, server-priced checkout, COD orders, idempotency, and order tracking.
- Phase 5 — admin orders, status transitions, invoices/packing slips, and the dashboard.
- Phase 6 — manual bKash/Nagad verification, coupons, editable settings, setup wizard, and business presets.
- Phase 7 — Steadfast courier adapter and fraud controls (blocklist, rate limits, TrxID checks).
- Phase 8A — launch-critical wallet UX, editable delivery zones, paid-only revenue, payment re-verify, coupon editing, and Turnstile fallback.
- Phase 8B — SEO/OG/sitemap, Meta Pixel + Conversions API, static pages, signed order confirmation, My orders, and accessibility.
- Fork and connect — fork → import in Workers Builds, ID-less bindings, idempotent deploy script, and the schema setup guard.

## Owner decisions (do not change without asking)
- Manual bKash/Nagad stays the default, zero-fee payment flow. Cash on delivery stays.
- UddoktaPay is the first optional payment gateway (adapter, off by default). Other gateways come later.
- Optional customer accounts: Google sign-in first, then email magic links. No passwords. Guest checkout stays the default.
- No customer SMS/OTP login and no paid services in the default setup.
- Default fraud limits: 5 orders per phone and 50 per IP per 24 hours (the IP limit is higher because many mobile users share carrier IPs).
- Only ADMIN_PASSPHRASE is required. Optional keys are commented out in .dev.vars.example and documented in the README.
- Images: default is the Worker `/img/*` route. r2.dev is for testing only (rate-limited, no caching); production uses a custom domain.

## Order of work

### 8A. Launch-critical — DONE (branch `phase-8a`)
- Manual bKash/Nagad checkout UX: "Copy number" and "Copy amount" buttons, mobile dial link (verify USSD codes against current provider docs),
  optional owner-uploaded QR image (R2), Bangla/English steps for personal vs merchant wallets, clear "not confirmed until verified" notice.
- "Image address (R2 public URL)" field in Admin > Settings, stored in the settings table, takes priority over the R2_PUBLIC_URL variable.
  Hide the "images are served through the Worker" banner once it is set. Help text: custom domain for production, r2.dev for testing only.
- Editable district-to-zone mapping and add/remove delivery zones.
- Paid-only (cash collected) dashboard metric and configurable low-stock threshold.
- Explicit re-verify action for rejected wallet payments.
- Order note field next to the status transition buttons.
- Full coupon edit (value, date window, max uses).
- Decide how to handle stock restores for deleted products/variants.
- Turnstile script load failure: friendly retry/fallback.
- Deferred: Nagad dial link (no official USSD source found); QR orphan cleanup; verify the image-address Test against a real public R2 URL.

### 8B. Polish, SEO, reach — DONE (branch `phase-8b`)
Delivered: canonical/hreflang/OG/Twitter, noindex rules, 160-char meta descriptions, sitemap + robots, optional Meta Pixel/Conversions API, floating Messenger/WhatsApp, editable About/Delivery/Returns, signed-cookie order confirmation, "My orders", WCAG AA contrast tests + dark/soft palette fixes, Bangla error messages/digits, free-shipping hint, localized mini-cart titles, and preset attribute fields in the product editor.
- Bangla server-side error messages, accessibility fixes, Bangla digits, free-shipping progress hint.
- SEO: canonical links, noindex for filtered shop URLs, meta descriptions, sitemap, robots, hreflang.
- Facebook Pixel (only when configured) and optional Conversions API via waitUntil, floating Messenger/WhatsApp button, editable static pages.
- "My orders" page: order numbers saved in the browser plus a phone check. No login.
- Order confirmation without the "resubmit form" warning.
- Wire preset attribute labels into the admin product editor.

### 9. Caching and resilience — DONE (branch `phase-9`, awaiting review/merge)
- Language-aware anonymous page cache for `/`, `/shop`, `/p/<slug>`, and `/page/<slug>`: 60 s fresh + 2 min stale, never admin/API/cart/checkout/order/`Set-Cookie`/non-200. Cache API on a custom domain, in-isolate memory on `*.workers.dev`/localhost.
- Parsed config and home sections cached per isolate for 30 s; admin settings/setup writes invalidate immediately. CPU microbenchmark: uncached parse p50 0.142 ms / p95 0.390 ms vs cached p50 0.0003 ms / p95 0.0004 ms (local parse only; D1 latency is separate).
- Public-only R2 snapshot (400 products / 3 MB / 500 categories; `waitUntil` CPU still counts toward the 10 ms Free limit) written with `waitUntil` after every successful admin save. Random per-install key in `settings.snapshot_id`; rediscovered by prefix listing when D1 is down.
- 30 s per-isolate D1 circuit breaker; degraded home/shop/product/static pages from the snapshot, in-memory title search, ordering-paused fallback for cart/checkout/order/track, admin database-unavailable notice, `503 db_unavailable` APIs. Development-only `SIMULATE_D1_FAILURE=1`.
- Fail-soft audit: CAPI/courier/Turnstile timeouts preserved; Turnstile capped at 3 s and fails open; R2 image/snapshot/upload/delete calls capped at 5 s; courier timeout now covers the response body.
- Admin order phone filter moved from the GET URL to a POST + HttpOnly `admin_order_phone` cookie (`Secure` on https, `SameSite=Strict`, `Path=/admin`, `Max-Age=600`).
- Sitemap categories are limited to active categories that have an active product (directly or through an active child); orphaned children of inactive parents are not advertised.
- FTS delete+insert is one atomic batch; a failed write keeps the previous index row.
- Handler-level no-GET-writes test added. Query audit with 5,000 synthetic products: parent-category price sorting uses `idx_products_status_price` without a temp sort (4,500 candidates, 13 returned); low-stock count uses `idx_variants_stock` (1,766 candidates, 1 aggregate); sitemap category read uses `idx_products_status_cat` (7 candidates, bounded at 2,000).

### 8P. UddoktaPay adapter (optional, off by default) — DONE (branch `phase-8p`, awaiting review/merge)
Delivered: official `checkout-v2`/`verify-payment` client, settings-gated checkout, amount/order/invoice verification, unique invoice, admin re-check, the 0012 orders-table migration, and tests. Live sandbox verification and abandoned-order expiry remain in BACKLOG.
- Read the official docs (uddoktapay.readme.io) and official libraries first. Test only against the sandbox. Never commit keys.
- `PaymentGateway` interface (createCharge, verifyPayment) with a thin fetch-based UddoktaPay client. Optional secret UDDOKTAPAY_API_KEY plus the shop's panel URL stored in settings (https only, no private addresses). Hidden when not configured.
- Order becomes paid only after server-side verification where amount and order number match our record. Idempotent, race-safe, one invoice/transaction can never mark two orders paid.
- Safe migration for the payment_method CHECK constraint on existing databases (with an upgrade test).
- Admin "Re-check payment" button, timeline events, mismatch banner. Refunds stay manual.
- Stock policy for abandoned gateway orders (simplest free mechanism, approved in the plan step).
- Unknown to confirm before launch: where the shop owner's UddoktaPay panel runs and what it costs (it may not be free), and current terms for business use of personal wallets.

### 8C. Optional customer accounts (off by default) — DONE (branch `phase-8c`, awaiting review/merge)
Delivered: Google sign-in, Resend magic links, stateless signed-cookie sessions, order history/claims, saved addresses, checkout prefill, settings UI, migration 0013, and tests. Live Google sign-in was verified on `bdcommerce-test`; live Resend delivery remains in BACKLOG.
- Google sign-in first (owner supplies their own Google Cloud OAuth client; app must be "In production"), then email magic links via a free-tier email service.
- No passwords. Signed-cookie sessions, no D1 writes per request. Order history and saved addresses.
- Never link past orders by phone number alone: only orders placed while signed in, or claimed with order number + phone.
- Owner guide covers the Google Cloud setup in Bangla and English.

### 10. Load test, packaging, docs
**10A load tests — DONE (branch `phase-10a`)**: k6 browse/spike/cache/checkout-race, throwaway D1 seed, measured free-tier usage, and cleanup.
**10B packaging/docs — DONE (branch `phase-10b`, awaiting review/merge)**: README refresh, `doc/CUSTOMIZE.md`, English/Bangla owner guides, `scripts/setup.sh`, `scripts/sync-upstream.sh`, and the optional account/payment setup links.
**Deploy-script check:** the first-deploy and existing-database paths were exercised with a throwaway Worker (auto-provisioned D1/R2, migrations 0000–0013, health/storefront/admin 200). **Remaining acceptance check:** run the same flow on a genuinely new Cloudflare account, which needs the owner’s own signup, plus the real-credentials launch checklist.

## Before any real shop goes live (checklist)
- [ ] After deploying Phase 9, save Settings once (or another admin form) and confirm a `snapshot/catalog-*` object exists in R2, so degraded browsing works before the first incident.
- [ ] Steadfast verified with real merchant credentials (test parcel created and refreshed).
- [x] District-to-zone mapping is editable (verify it is correct for the shop's delivery areas).
- [x] Paid-only revenue metric exists so cash collected is not confused with placed orders.
- [ ] Turnstile decision made (enabled or deliberately off) and fraud limits reviewed.
- [ ] Strong ADMIN_PASSPHRASE set (16+ random characters).
- [ ] GUI test passed on the deployed shop: setup wizard, image upload, COD and bKash checkout, order lifecycle.
- [ ] Share previews checked with Facebook's Sharing Debugger on a product link (and in WhatsApp and Messenger).
- [ ] Fork-and-connect test on a fresh account (fork, import repository, first deploy provisions D1/R2, runtime `ADMIN_PASSPHRASE`, setup wizard).
- [ ] Image serving decided: Worker route (default) or custom-domain R2 URL.
- [ ] Custom domain connected (needed for the Cache API; `*.workers.dev` uses the smaller in-isolate cache).
- [ ] Payment approach decided: manual only, or manual plus UddoktaPay.
- [ ] Backups: D1 export schedule and R2 copy.
