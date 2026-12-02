# Roadmap

Current order of work after Phase 8B. Where this file and doc/PLAN.md disagree about the order or scope of the remaining Phases 8P-10, this file wins.
Read it together with doc/BACKLOG.md and doc/DECISIONS.md at the start of every session. Do one item per session.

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

### 8P. UddoktaPay adapter (optional, off by default)
- Read the official docs (uddoktapay.readme.io) and official libraries first. Test only against the sandbox. Never commit keys.
- `PaymentGateway` interface (createCharge, verifyPayment) with a thin fetch-based UddoktaPay client. Optional secret UDDOKTAPAY_API_KEY plus the shop's panel URL stored in settings (https only, no private addresses). Hidden when not configured.
- Order becomes paid only after server-side verification where amount and order number match our record. Idempotent, race-safe, one invoice/transaction can never mark two orders paid.
- Safe migration for the payment_method CHECK constraint on existing databases (with an upgrade test).
- Admin "Re-check payment" button, timeline events, mismatch banner. Refunds stay manual.
- Stock policy for abandoned gateway orders (simplest free mechanism, approved in the plan step).
- Unknown to confirm before launch: where the shop owner's UddoktaPay panel runs and what it costs (it may not be free), and current terms for business use of personal wallets.

### 8C. Optional customer accounts (off by default)
- Google sign-in first (owner supplies their own Google Cloud OAuth client; app must be "In production"), then email magic links via a free-tier email service.
- No passwords. Signed-cookie sessions, no D1 writes per request. Order history and saved addresses.
- Never link past orders by phone number alone: only orders placed while signed in, or claimed with order number + phone.
- Owner guide covers the Google Cloud setup in Bangla and English.

### 9. Caching and resilience
See the Phase 9 items in doc/BACKLOG.md (cache key must include the language cookie, snapshot fallback, degraded mode, purge hooks, query audit).

### 10. Load test, packaging, docs
k6 load tests against a staging deployment only, README, owner guide (Bangla and English), docs/CUSTOMIZE, fork-and-connect test on a fresh account.

## Before any real shop goes live (checklist)
- [ ] Steadfast verified with real merchant credentials (test parcel created and refreshed).
- [x] District-to-zone mapping is editable (verify it is correct for the shop's delivery areas).
- [x] Paid-only revenue metric exists so cash collected is not confused with placed orders.
- [ ] Turnstile decision made (enabled or deliberately off) and fraud limits reviewed.
- [ ] Strong ADMIN_PASSPHRASE set (16+ random characters).
- [ ] GUI test passed on the deployed shop: setup wizard, image upload, COD and bKash checkout, order lifecycle.
- [ ] Share previews checked with Facebook's Sharing Debugger on a product link (and in WhatsApp and Messenger).
- [ ] Fork-and-connect test on a fresh account (fork, import repository, first deploy provisions D1/R2, runtime `ADMIN_PASSPHRASE`, setup wizard).
- [ ] Image serving decided: Worker route (default) or custom-domain R2 URL.
- [ ] Custom domain connected (needed for caching in Phase 9).
- [ ] Payment approach decided: manual only, or manual plus UddoktaPay.
- [ ] Backups: D1 export schedule and R2 copy.
