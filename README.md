# BD Commerce

> ### Installing — read this first
>
> **Fork and connect (recommended).** Fork this repository on GitHub, then in Cloudflare open **Workers & Pages → Create → Import a repository** and pick your fork. The Worker name must be `bdcommerce` (it must match `name` in `wrangler.jsonc`), the Build command is `pnpm run build`, and the Deploy command is `pnpm run deploy`. After the first deploy, add the runtime secret `ADMIN_PASSPHRASE` under **Worker → Settings → Variables and Secrets**, then open `/admin` and finish the setup wizard.
>
> Updates come from GitHub's **Sync fork → Update branch**, which triggers a new Cloudflare deploy. Back up your database first. See [Updating](#updating) for details.
>
> A [one-click button](#alternative-one-click-button-creates-a-separate-copy-no-sync-fork) remains available until this flow is tested end to end. It creates a separate copy of the repository, so **Sync fork does not apply** to it.
>
> Owner guides: [English](doc/OWNER-GUIDE.en.md) · [বাংলা](doc/OWNER-GUIDE.bn.md). Developer customization: [doc/CUSTOMIZE.md](doc/CUSTOMIZE.md). Optional accounts: [doc/ACCOUNTS.md](doc/ACCOUNTS.md).

A free-tier, config-driven e-commerce template for small Bangladeshi businesses.
Built with Astro SSR, Hono, D1, and R2 on Cloudflare Workers. It is built for the
way Bangladeshi shops sell: guest checkout with a phone number, cash on delivery,
manual bKash/Nagad payments, Bangla and English, and delivery by district.

**Status:** Phases 0–9, 8P (optional UddoktaPay), 8C (optional customer accounts),
and 10A/10B (load tests, packaging, docs) are implemented across phase branches;
review/merge into `main` is the owner's step. The remaining launch check is the
fresh-account fork-and-connect test. The order of work is in
[`doc/ROADMAP.md`](doc/ROADMAP.md).

## What it does today

- **Storefront:** section-based home page, shop with category filter, sorting and
  full-text search (English and Bangla), product pages with variants, cart, and
  checkout. Bangla and English, mobile first, four theme presets.
- **Checkout:** guest checkout with name, phone, and a division → district →
  upazila address. Cash on delivery, manual bKash/Nagad, or optional verified
  UddoktaPay. Order confirmation and tracking by order number plus phone.
- **Admin (`/admin`):** setup wizard, products with variants and images,
  categories, orders with a status flow, invoice and packing slip, dashboard,
  coupons, blocklist, and a settings page that changes the shop without a redeploy.
- **Fraud controls:** order limits per phone and per network, a blocklist,
  advance payment for flagged phones, duplicate-TrxID rejection (global across
  payment methods), and optional Cloudflare Turnstile.
- **Courier (optional):** send confirmed orders to Steadfast from the admin.
- **Resilience basics:** atomic stock handling, idempotent checkout, and a
  messenger/phone fallback if the database is unavailable.
- **Page cache and degraded browsing:** anonymous home, shop, product, and static
  pages use a short cache (60 s fresh + 2 min stale) that is language-aware and
  never stores admin, cart, checkout, order, or `Set-Cookie` responses. A public
  catalog snapshot in R2 keeps those pages readable while D1 is unavailable
  (the breaker retries every 30 s), with ordering paused and Messenger/WhatsApp/
  phone links shown.
- **SEO and sharing:** canonical and hreflang links, noindex rules for filtered
  shop URLs, Open Graph/Twitter cards, `sitemap.xml`, and `robots.txt`.
- **Facebook (optional):** Meta Pixel with ViewContent, AddToCart,
  InitiateCheckout and Purchase, plus an optional server-side Conversions API
  that never blocks checkout.
- **Content and customers:** editable About/Delivery/Returns pages, a "My orders"
  page that remembers order numbers on this device, a signed-cookie order
  confirmation, and optional customer accounts (Google sign-in, Resend magic links,
  order history/claims, saved addresses).
- **Optional UddoktaPay:** server-side `checkout-v2` / `verify-payment`, pending
  orders, admin re-check, amount/order/invoice matching, and unique invoices.
- **Measured load tests:** k6 browse/spike/cache/checkout-race scripts and the
  free-tier measurements are in [`loadtest/README.md`](loadtest/README.md) and
  [`doc/DECISIONS.md`](doc/DECISIONS.md).
- **Accessibility and themes:** WCAG AA contrast tests for every preset,
  `color-scheme`, labelled controls, live regions, and Bangla digits in admin
  counts.

## Before you launch a real shop

The template is not "finished" until this checklist is done (details in
[`doc/ROADMAP.md`](doc/ROADMAP.md)):

- [ ] Fork-and-connect test on a fresh account: fork, import the repository, let the
      first deploy provision D1/R2, add `ADMIN_PASSPHRASE` as a runtime secret, and
      finish the setup wizard.
- [ ] Verify the Steadfast integration with real merchant credentials. It has only
      been tested against a stand-in, not the live service.
- [ ] If UddoktaPay is enabled, complete a real sandbox payment, return, webhook,
      and admin re-check; abandoned orders reserve stock until cancelled.
- [ ] If accounts are enabled, verify Google sign-in with the exact production
      redirect URI and a verified Resend sender/domain for magic links.
- [ ] Set a strong `ADMIN_PASSPHRASE` (16+ random characters).
- [ ] Review the delivery zones and the district → zone mapping in Admin → Settings.
- [ ] Decide whether Turnstile is enabled, and review the fraud limits.
- [ ] Run the shop on a staging deployment first: setup wizard, image upload,
      cash-on-delivery and bKash checkout, and a full order lifecycle.
- [ ] Decide how images are served (see "Serving images").
- [ ] Connect a custom domain (needed for page caching later).
- [ ] Set up backups (D1 export and an R2 copy).

## Fork and connect (recommended)

1. **Fork** this repository on GitHub.
2. In Cloudflare, open **Workers & Pages → Create → Import a repository** and choose your fork.
3. Set the **Worker name** to `bdcommerce` to match `name` in `wrangler.jsonc`. On Wrangler v3+ Workers Builds overrides a mismatch with the dashboard name via `WRANGLER_CI_OVERRIDE_NAME` and may open a PR to align the config; matching avoids that.
4. Set the **Build command** to `pnpm run build`.
5. Set the **Deploy command** to `pnpm run deploy`. This runs `scripts/deploy.mjs`, which handles the first deploy safely.
6. Deploy. On the first run the database does not exist yet, so the script runs `wrangler deploy` first (auto-provisioning D1 and R2 from the ID-free bindings) and then applies the migrations. Later deploys apply migrations first, then deploy the Worker.
7. Open the Worker → **Settings → Variables and Secrets** and add `ADMIN_PASSPHRASE` as a **runtime secret** (a random passphrase of at least 16 characters, for example `openssl rand -base64 24`). It is not a build variable. Admin login stays disabled for missing, short, or placeholder/known-weak values.
8. Open `/admin`, sign in, and finish the setup wizard. No terminal is needed.

The template contains **no account IDs or resource IDs**. The first deploy creates the resources in your account and they are never committed to the repository. `ADMIN_PASSPHRASE` is the only required secret.

If the database tables are missing (for example before the first migration completes), every page shows a friendly Bangla/English message telling you to set the Deploy command to `pnpm run deploy` and redeploy. `/api/health` keeps responding.

Every push to the production branch deploys again. Migrations run on every deploy and must stay compatible with the previously deployed code: additive only, with no drops or renames in the same release.

## Updating

1. **Back up first:** export the D1 database (and copy R2 if you keep important images there).
2. In your GitHub fork, choose **Sync fork → Update branch**.
3. Cloudflare redeploys the production branch automatically.
4. Conflicts should only appear in files you changed yourself. Keep business-specific changes in `site.config.ts` and the Admin → Settings table so Sync fork rarely conflicts.

GitHub Sync fork is the update path for forks; there is no linked upstream remote to maintain.

## Troubleshooting

| Problem | Fix |
| --- | --- |
| Worker name mismatch | The dashboard Worker name should match `name` in `wrangler.jsonc`. The documented error is `The name in your Wrangler configuration file (<Worker name>) must match the name of your Worker` ([docs](https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/#workers-name-requirement)). On Wrangler v3+ Workers Builds overrides the config name with `WRANGLER_CI_OVERRIDE_NAME` (the dashboard name) and may open a PR to align it; name both `bdcommerce` to avoid this. |
| First deploy skips or fails at the database step | Set the Deploy command to `pnpm run deploy`. It checks for the D1 database, deploys first when it is missing, then applies migrations. |
| Admin login says it is not configured | Add the runtime secret `ADMIN_PASSPHRASE` under Worker → Settings → Variables and Secrets (not Build variables), then reload `/admin`. |
| First-deploy migration failure | Read the Workers Builds log. Fix the cause and retry the build; the deploy script is safe to rerun. Newer migrations must stay additive so the previous code keeps working while migrations run. |

## Alternative: one-click button (creates a separate copy, no Sync fork)

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/taxin404/bdcommerce)

Clicking the button makes a separate copy of this repository in your GitHub account and deploys it. It asks for `ADMIN_PASSPHRASE`. It is **not a linked fork**, so GitHub's **Sync fork** does not apply. To update that copy, add the template as a git remote and merge manually:

```bash
git remote add upstream https://github.com/taxin404/bdcommerce.git   # first time only
git fetch upstream
git merge upstream/main
git push
```

The button remains an alternative only until the fork-and-connect flow has been tested on a fresh account.

## Requirements

- Node.js >= 22.23.4
- pnpm
- A GitHub account (fork the repository) and a Cloudflare account for deployment (neither is needed for local development)
- R2 may require a payment method on file, even within the free allowance

## Local development

```bash
pnpm install
pnpm db:migrate:local
pnpm db:seed
pnpm dev
```

Open <http://localhost:4321>. Astro runs on Cloudflare's `workerd` runtime locally;
D1 and R2 are emulated. Demo products use `/placeholder.svg` until real images are
uploaded in the admin.

`pnpm db:seed` loads a demo catalog for three business types: clothing with
size/colour variants, food with weight options, and electronics with spec
attributes. It only targets local D1. It deletes all local catalog rows
(products, variants, images, and categories) and reloads the demo data; orders,
settings, coupons, and the blocklist are left untouched.

Copy `.dev.vars.example` to `.dev.vars` for local secrets. `ADMIN_PASSPHRASE` is
the only key that is active in the example; set a long value to use the admin.
Uncomment only the optional keys you want to test (Turnstile and Steadfast each
need both of their keys). Never commit `.dev.vars`.

## Admin

Open <http://localhost:4321/admin/login> and sign in with `ADMIN_PASSPHRASE`.
The first login creates a random `session_salt` row in the D1 `settings` table;
the httpOnly `SameSite=Lax` session cookie is HMAC-signed with a key derived
from the passphrase via HKDF-SHA256 and lasts 7 days. Five failed attempts per
15 minutes from one IP are rejected. The admin UI is available in Bangla and
English and is designed for phones as well as desktops.

### Setup wizard and presets

On a new shop, `/admin` redirects to the first-run setup wizard (`/admin/setup`)
until setup is complete and the catalog is empty. It collects the business name,
logo, delivery fees, payment numbers, and a first category. Business presets
(clothing, food, electronics, baby gifts) can add sample categories and products;
applying a preset is add-only and safe to repeat, and never touches existing products.

### Products and images

Create categories, create and edit products with variants, and upload images.
Uploads are resized in the browser to 400, 800, and 1600 px WebP (quality 0.8);
the Worker validates the WebP header and a 1 MB per-file limit, then stores three
objects under `products/{productId}/{uuid}-{thumb|md|full}.webp`. A product or
variant that appears in a pending, confirmed, or shipped order cannot be deleted;
archive or deactivate it instead.

### Orders and dashboard

- **Orders:** filter by status, date range (Asia/Dhaka days), and phone, with keyset
  pagination. Order detail shows the stored item snapshots, customer details, totals,
  and a timeline.
- **Status flow:** pending → confirmed → shipped → delivered. Cancel from pending or
  confirmed; return from shipped or delivered. Cancelling or returning restores
  stock once for tracked items, releases a coupon use once, and marks a paid order
  refunded. An optional note is stored with each change.
- **Printing:** an invoice and a packing slip, in Bangla or English, built only from
  what was stored on the order.
- **Dashboard:** today's orders, pending orders, this week's revenue, a paid-only
  "cash collected" figure, and low-stock tracked variants (the threshold is a setting).

### Coupons

Percent or fixed coupons with a minimum subtotal, a date window, and a maximum
number of uses. They are validated on the server and counted atomically with the
order. Admin can edit a coupon; maximum uses cannot go below the number already used,
and edits never change discounts already stored on past orders.

### Settings

Admin → Settings changes the shop without a redeploy: name, tagline, logo, theme
preset, image address, delivery zones and the district → zone mapping, free-shipping
threshold, payment methods and wallet numbers (with an optional QR image),
fraud controls, the low-stock threshold, contact details, social links, and the
order of the home page sections. If a value is invalid, the page names the field.

### Blocklist

Block a phone number from an order page or from `/admin/blocklist`. Blocked phones
get a polite message at checkout. Phones can also be flagged, which forces them to
pay in advance by bKash/Nagad instead of cash on delivery.

### Serving images

Images load from the image address when one is set (a public R2 bucket or custom
domain). When none is set, the `/img/*` Worker route streams the same objects with
`Cache-Control: public, max-age=31536000, immutable`, and the admin shows a banner
recommending public R2 access. Serving straight from R2 keeps image traffic off the
Worker request budget.

- **Recommended:** Admin → Settings → "Image address (R2 public URL)". It is stored
  in the database, so a deploy cannot reset it, and it takes priority over the
  `R2_PUBLIC_URL` variable.
- **Alternative:** the optional `R2_PUBLIC_URL` variable (Worker → Settings →
  Variables and Secrets). It is not requested during fork-and-connect setup.
- Use a custom domain on the bucket for production. The free `r2.dev` address is
  for testing only: it is rate-limited and not cached.
- Logo and QR addresses are saved when uploaded. Re-upload them if you later change
  how images are served.

## Storefront

- `/` — section-based home page from `settings.home_sections`
- `/shop` — category filter, newest/price sort, keyset pagination, and FTS5 search
- `/p/[slug]` — image gallery, variant selector, stock state, and JSON-LD Product data
- `/cart`, `/checkout` — cart and checkout
- `/order/[number]`, `/track` — order confirmation and tracking

### Caching and degraded mode

- Anonymous `GET /`, `/shop`, `/p/<slug>`, and `/page/<slug>` responses are cached
  for **60 seconds fresh** and may be served stale for another **2 minutes** while
  one background request refreshes them. The key includes the host, path, normalized
  query, and resolved language (the `locale` cookie; `?lang=` requests bypass
  the cache because they set that cookie), so a Bangla page is never served to
  an English visitor. Shop keys use an allowlist (`q`, `category`, `sort`,
  `featured`, `cursor`); tracking/click-id parameters and query strings on
  other pages are ignored, so ad clicks and bots cannot flood the cache.
- `/admin`, `/api`, `/cart`, `/checkout`, `/order*`, `/orders`, and `/track` are
  never cached. Responses with `Set-Cookie`, `no-store`, a non-200 status, a
  non-HTML body, or an admin session cookie are never stored.
- The Cache API is used only on a custom domain. On `*.workers.dev` and localhost the
  same rules use a small in-isolate memory cache, so caching is best-effort in
  preview.
- An admin product/category/settings/setup/preset/image save clears this isolate's
  in-memory page cache and asks the Cache API to delete the home/shop/static keys.
  Other isolates and product pages can show the previous page for up to 2 minutes;
  the Settings page explains this window.
- Every successful product/category/settings/setup/preset/image save also rewrites a **public-only catalog snapshot** in R2
  (`snapshot/catalog-<random-id>.json`, id stored in `settings.snapshot_id`). It
  contains only data the storefront already shows: shop name/theme, public contact
  and social links, delivery zones/fees, wallet payment numbers, home sections,
  active categories, and up to 400 active products / 3 MB. It never contains
  fraud settings, tracking ids, secrets, or order/customer data.
- If D1 fails, a per-isolate **30-second circuit breaker** serves home/shop/product/
  static pages from that snapshot with a “browsing a saved copy” banner. Shop search
  filters titles in memory. Cart/checkout/order/track show an ordering-paused page
  with the saved Messenger/WhatsApp/phone links; admin shows a clear database-
  unavailable notice. API routes return `503 { code: "db_unavailable" }`. Degraded
  pages are `no-store`, so recovery is not delayed by the stale window.
- The snapshot is created/refreshed by admin writes. It is capped at 400 products because
  `waitUntil` extends execution time but its CPU still counts toward the Workers Free
  limit (10 ms/request); the local 400-product build is p50 ~4.4 ms / p95 ~5.3 ms.
  Admin pages show a warning when the snapshot is stale or the last rewrite failed.
  After enabling Phase 9 on an
  existing shop, save Settings once to create the first snapshot.
- Development only: `SIMULATE_D1_FAILURE=1` in `.dev.vars` exercises the degraded
  paths. It is ignored in production.
- `/orders` — "My orders" saved on this device (phone check, no login)
- `/page/[slug]` — editable About, Delivery and Returns pages
- `/404` — friendly not-found page

Search uses the `product_fts` FTS5 table. Admin product create, update, and delete
rebuild the row for that product, and draft/archived products are removed from the
public index. Admin → Dashboard has a "reindex search" action that rebuilds the
whole index if it ever drifts. Category filters include the selected category plus
its direct children. Pagination is keyset-based (cursor), never `OFFSET`.

## SEO and sharing

Every public page has a canonical URL, `bn`/`en`/`x-default` hreflang alternates,
and Open Graph/Twitter tags. Meta descriptions are trimmed to 160 characters.
Product pages add `og:type=product` and `product:price:*`; the default social image
is the bundled 1200×630 `public/og-default.png` (an SVG logo is not a valid
`og:image`). Any shop search, sort, `featured`, or pagination URL is
`noindex, follow` with the clean `/shop` canonical; a single-category
`/shop?category=…` page stays indexable. `/sitemap.xml` lists the home page, shop,
published static pages, active categories and active products (keyset-paginated,
capped), and `/robots.txt` blocks `/admin`, `/api`, `/cart`, `/checkout`, `/order`,
`/orders` and `/track`. Both are served with HTTP cache headers.

Product images are WebP; some social scrapers still prefer JPEG. See the launch
backlog item about sharing previews.

### Facebook Pixel and Conversions API (optional)

The Meta Pixel loads only when you enter a **Pixel ID** in Admin → Settings. It
fires `ViewContent` on product pages, `AddToCart`, `InitiateCheckout`, and
`Purchase` once per order (a shared `event_id` and a browser guard). Automatic
advanced matching is disabled, so the Pixel does not scrape checkout fields.

The server-side **Conversions API** is optional and runs only when the
`FB_CAPI_ACCESS_TOKEN` secret is also set and the toggle is on. It is sent with
`waitUntil` after a new order commits, never blocks checkout, is skipped for
fraud-rejected or idempotent orders, and hashes email, phone, name and district
before sending. Meta receives the matching `fbp`/`fbc` cookies and the request
IP/user-agent for matching; these are never logged or stored. Tell your customers
this in your privacy policy and get consent where the law requires it. Leave the
Pixel ID blank if you are unsure.

### Editable static pages

About, Delivery and Returns are plain-text pages edited in Admin → Settings in both
Bangla and English (stored in `settings.pages`). They render escaped with line
breaks preserved, never as HTML, so content cannot inject scripts. Empty pages are
hidden from the footer and the sitemap and return 404.

### My orders

`/orders` remembers up to 10 order numbers placed on this device in
`localStorage`; it never stores the phone, name or address. A customer enters the
checkout phone number and the browser posts the numbers to
`POST /api/orders/lookup`, which returns summaries only for matching orders. The
page has a clear button and is `noindex`, no-store, no-referrer.

## Cart and checkout

The cart lives in `localStorage` (`bd_cart_v1`) and is shown by a small Preact
mini-cart in the header. Stored prices and titles are display-only: `POST
/api/cart/price` and `POST /api/checkout` always re-read products and variants
from D1, use `variant.price` when set (otherwise the product price), look up the
delivery zone from the district, and recompute subtotal, shipping, discount, and
total. Client-supplied prices, discounts, and shipping fees are ignored.

Every submission must include a client-generated `idempotency_key`; retries and
double taps return the same order instead of creating another. The key is tied to
the cart and delivery details, and the server stores a request fingerprint, so
changing the order intent cannot silently return an older order. Tracked variants
are decremented in the same `db.batch` as the order, items, and event rows. A
one-row `checkout_guard` CHECK rolls the whole order back if stock ran out. Products
with `track_stock = 0`, and products with no variants, are orderable without a
stock check or decrement.

`/order/[number]` and `/track` require the order number plus the phone number
used at checkout. After checkout the confirmation page uses a short-lived signed
`HttpOnly` cookie scoped to `/order/<number>` (15 minutes, `SameSite=Lax`,
`Secure` on HTTPS), so the customer lands on a normal URL, refresh works, and the
phone never appears in the URL, history or referrer. Without a valid cookie the
page falls back to the phone POST form, and that form is rate-limited. Both pages
are read-only, `no-store`, `noindex` and send `Referrer-Policy: no-referrer`.

If D1 is unavailable while creating an order, the API returns a structured 503
with a prefilled Messenger/WhatsApp/tel fallback built from the shop's contact and
social settings, so the customer can still send the order manually.

### Payments

- **Cash on delivery** is always available unless switched off.
- **Manual bKash and Nagad:** the checkout shows your wallet number and the exact
  amount, with copy buttons and (for bKash) a dial link on phones. The customer sends
  the money in their own app and enters the sender number and TrxID. The order waits
  as **pending verification** until you check the payment in your wallet app and
  press Verify or Reject in the order page. The checkout shows steps for personal or
  merchant wallets, an optional QR image you upload, and a clear notice that the
  order is not confirmed until verified.
- **Duplicate TrxIDs** are rejected, so one payment cannot pay for two orders.
- **UddoktaPay (optional):** add `UDDOKTAPAY_API_KEY` as a Worker secret, put the
  panel URL in Settings, and enable it. The customer is redirected to the gateway;
  the Worker marks the order paid only after verifying `COMPLETED`, the amount,
  the order number, and the invoice. A return/webhook is required. Abandoned
  gateway orders keep stock reserved until the owner cancels them. Live sandbox
  verification remains on the launch checklist.

### Fraud controls

Defaults: 5 orders per phone and 50 per network (IP) in 24 hours. The network limit
is higher because many mobile customers share one carrier IP; raise it further if
real buyers are blocked. IP addresses are salted and hashed, never stored in the
clear. Coupon checks and order tracking also have small in-memory rate limits. All
limits and the advance-payment rule are editable in Admin → Settings.

### Bangladesh geo data and delivery zones

`src/data/bd-geo.json` contains 8 divisions, 64 districts, and 495 upazilas,
generated by `node scripts/generate-bd-geo.mjs` from the MIT-licensed
[`nuhil/bangladesh-geocode`](https://github.com/nuhil/bangladesh-geocode)
dataset (BBS geo-codes, pinned upstream commit; license text in
`src/data/bd-geo.LICENSE`). The server validates the full division → district →
upazila hierarchy; unknown or mismatched names are rejected.

Delivery zones, their fees, and the district → zone mapping are editable in
Admin → Settings. Districts without a mapping use the fallback zone. Orders keep
the fee they were placed with. Shops that still use the old two-zone setup (Dhaka and
outside Dhaka) keep working without changes.

### Courier (optional)

With `STEADFAST_API_KEY` and `STEADFAST_SECRET_KEY` set, confirmed orders show a
"Send to courier" panel in the admin. It creates a parcel, stores the consignment and
tracking code, and can refresh the status. Without the keys the panel is hidden and
nothing else changes. **This integration has not yet been verified with real
credentials**; see the launch checklist.

### Turnstile

Turnstile is optional and is enforced only when both `TURNSTILE_SITE_KEY` and
`TURNSTILE_SECRET_KEY` are set. Without them checkout works normally. The
official always-pass test keys are listed in `.dev.vars.example` comments; copy
them into a git-ignored `.dev.vars` only for local testing, and replace them
with real keys in production. An invalid token fails the checkout, while a
Siteverify 5xx/429/network outage fails open so a Cloudflare incident cannot
take checkout down. If the widget script cannot load, the checkout page shows a
retry button and the messenger/phone fallback.

## Customer accounts (optional)

Customer accounts are off by default; guest checkout stays the default. With a
Google Web OAuth client (`GOOGLE_CLIENT_SECRET` + client ID in Settings) and/or a
verified Resend sender (`RESEND_API_KEY` + from address in Settings), customers can
sign in without passwords, see orders placed while signed in, claim past orders with
the order number + phone, and save addresses used to prefill checkout. Sessions are
stateless signed cookies; no D1 read/write is needed per request. Account pages are
`noindex`/`no-store`, skip the Pixel, and send `Referrer-Policy: no-referrer`.
Setup: [`doc/ACCOUNTS.md`](doc/ACCOUNTS.md).

## Themes, accessibility and home sections

Set `theme.preset` to `clean`, `bold`, `soft`, or `dark` (in `site.config.ts` or in
Admin → Settings). The presets live as CSS-variable sets in `src/themes/`;
`theme.primary`, `theme.accent`, `theme.radius`, and `theme.font` still come from
config and are validated before they reach an inline style.

`settings.home_sections` holds an ordered JSON array, editable in Admin → Settings.
Supported types are `announcement`, `hero`, `categories`, `featured`, `new`,
`banner`, `trust`, `testimonials`, and `faq`. Missing or invalid sections fall back
to the defaults in `src/lib/sections.ts`. Links are restricted to site-relative
paths or `http(s)` URLs.

The presets are tested against WCAG AA (4.5:1) for body, muted, link, button and
status colours, and each sets `color-scheme`. The dark preset uses its own light
link colour so text stays readable. Text links use `--color-primary-text` while
buttons keep the brand primary; Admin → Settings rejects a primary that is too
light for white button text. Storefront controls have labels, category chips use
`aria-current`, decorative characters are hidden from screen readers, the
mini-cart and tracking results are live regions, and admin coupon counts use
Bangla digits when the shop does.

In development, `pnpm exec astro dev logs` shows the number of database queries per
page (for example `[queries] home: 4`, `shop: 3`, `product: 4`, `checkout: 4`).

## Scripts

| Command | Purpose |
| --- | --- |
| `pnpm dev` | Start the local dev server |
| `pnpm build` | Build for Cloudflare Workers |
| `pnpm preview` | Preview the built Worker locally |
| `pnpm typecheck` | Generate binding types and run `astro check` |
| `pnpm test` | Run Vitest |
| `pnpm types` | Regenerate `worker-configuration.d.ts` |
| `pnpm db:generate` | Generate a D1 migration with Drizzle Kit |
| `pnpm db:migrate:local` | Apply migrations to local D1 |
| `pnpm db:seed` | Load the local demo catalog (clothing, food, electronics) |
| `pnpm db:migrate:remote` | Apply migrations to the deployed database (remote) |
| `pnpm run deploy` | Workers Builds deploy command: check the D1 database, apply migrations, and deploy the Worker (use `run`; plain `pnpm deploy` is a different pnpm command) |
| `node scripts/generate-bd-geo.mjs` | Regenerate `src/data/bd-geo.json` from the upstream dataset |
| `bash scripts/setup.sh` | Optional CLI path: install, build, deploy, and migrate (the dashboard fork-and-connect path is recommended) |
| `bash scripts/sync-upstream.sh` | Merge template updates into a fork, keeping its resource IDs and config |

## Secrets and optional settings

`ADMIN_PASSPHRASE` is the only required secret. The fork-and-connect setup asks for
nothing else. Add it for a deployed shop as a **runtime secret** in the Cloudflare
dashboard (Worker → Settings → Variables and Secrets, not Build variables), and copy
`.dev.vars.example` to `.dev.vars` for local use.
Admin session cookies are signed with a key derived from it via HKDF-SHA256 plus a
random per-install salt stored in the D1 `settings` table, so there is no separate
`SESSION_SECRET`.

| Name | Required? | What it does |
| --- | --- | --- |
| `ADMIN_PASSPHRASE` | Yes | Admin login (16+ random characters) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | No | Bot protection at checkout; enforced only when both are set |
| `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY` | No | Courier panel in the admin; hidden when not set |
| `FB_CAPI_ACCESS_TOKEN` | No | Optional server-side Meta Purchase events; leave unset to run only the browser Pixel |
| `UDDOKTAPAY_API_KEY` | No | Optional UddoktaPay gateway; hidden until the panel URL and key are set |
| `GOOGLE_CLIENT_SECRET` | No | Optional Google customer sign-in; needs the client ID in Settings |
| `RESEND_API_KEY` | No | Optional email magic links; needs a verified from address in Settings |
| `R2_PUBLIC_URL` | No | Serve images straight from R2 (the Admin → Settings image address takes priority) |

To add an optional secret to a deployed shop, use Worker → Settings → Variables and
Secrets and choose the **Secret** type. Secrets survive redeploys; plain variables
declared in `wrangler.jsonc` can be reset by a deploy. Never paste real keys into
issues, commits, or chat.

### Optional settings

| Name | Where | Effect when set | Effect when unset |
| --- | --- | --- | --- |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET_KEY` | secrets | Turnstile is enforced at checkout (only when **both** are set) | Checkout works normally, no bot check |
| `STEADFAST_API_KEY` / `STEADFAST_SECRET_KEY` | secrets | Courier send/refresh buttons appear on the order page | Every courier button is hidden |
| `FB_CAPI_ACCESS_TOKEN` | secret | Server-side Meta Purchase events (Conversions API) are sent from the Worker | Only the browser Pixel runs |
| `FB_CAPI_TEST_EVENT_CODE` | secret | Server events appear in Meta's Test Events tool (testing only) | Real events only |
| `UDDOKTAPAY_API_KEY` | secret | UddoktaPay checkout can be enabled with a panel URL | Gateway checkout is hidden |
| `GOOGLE_CLIENT_SECRET` | secret | Google sign-in can be enabled with a client ID | Google sign-in is hidden |
| `RESEND_API_KEY` | secret | Email magic links can be enabled with a from address | Email sign-in is hidden |
| `R2_PUBLIC_URL` | variable | Images load straight from public R2 (r2.dev or a custom domain) | Images stream through the Worker `/img/*` route |

**Facebook data and consent:** the Meta Pixel runs only when you enter a Pixel ID
in Admin → Settings, and the Conversions API sends server-side `Purchase` events
only when `FB_CAPI_ACCESS_TOKEN` is also set. When they run, order and customer
details (email, phone, name, district) are SHA-256 hashed before they leave the
Worker, and a shared `event_id` lets Meta de-duplicate the browser and server
events. Tell your customers this in your privacy policy and get consent where
your local law requires it. If you are unsure, leave the Pixel ID blank.

## Configuration

Edit `site.config.ts` for the starting shop name, theme, delivery zones, payment
numbers, social links, and feature flags. Runtime overrides live in the D1
`settings` table (JSON values keyed by config section) and are merged over these
defaults by `loadConfig()`; the admin screens write them. Only known config section
keys are merged. Unknown rows are ignored, and invalid rows are skipped with a
warning, so one bad setting cannot take the site down. Keep business-specific changes
in `site.config.ts` and the settings table so template updates merge cleanly.

## Free-tier notes

The default setup targets Cloudflare's free plan: 100,000 Worker requests/day and
about 10 ms CPU per request, plus D1's daily row read/write limits. R2 storage has a
free allowance but Cloudflare may require a payment method on the account. A custom
domain is recommended before enabling the Cache API, because it may not store
responses on `*.workers.dev` (those deployments use the smaller in-isolate memory
cache instead).

The page cache reduces **D1 reads and Worker CPU**, not the Worker request count:
a cached page still invokes the Worker so it can check the cache, resolve the
language, and return the response. Image traffic served directly from R2 (or a
custom image domain) is the main way to keep requests off the Worker. Worker code
must not create random values or do async work in the global scope; Cloudflare
rejects that when deployed even though it works locally.

**Measured baseline (Phase 10A):** the main mixed run used 40,968 Worker requests,
230,260 D1 rows read, 1,800 rows written, and CPU p50 0.743 ms / p99 9.184 ms on the
test account. The 1,000-VU spike held p95 at 249 ms; the checkout race produced
exactly 5 orders for a stock-5 product and one order for 20 repeated idempotency
keys. These limits are shared by the whole Cloudflare account, not per Worker or
database. Full method and caveats: [`loadtest/README.md`](loadtest/README.md) and
`doc/DECISIONS.md`.

## Project documents

| File | Purpose |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Rules for the coding agent (constraints, stack, workflow) |
| [`doc/ROADMAP.md`](doc/ROADMAP.md) | Current order of work and the launch checklist |
| [`doc/PLAN.md`](doc/PLAN.md) | The original phased build plan |
| [`doc/DECISIONS.md`](doc/DECISIONS.md) | Choices made during the build |
| [`doc/BACKLOG.md`](doc/BACKLOG.md) | Deferred items, tagged by phase |
| [`doc/IDEAS.md`](doc/IDEAS.md) | Ideas that are not scheduled yet |
| [`doc/CUSTOMIZE.md`](doc/CUSTOMIZE.md) | Developer customization: config, themes, sections, catalog, payments |
| [`doc/OWNER-GUIDE.en.md`](doc/OWNER-GUIDE.en.md) | Owner guide in English |
| [`doc/OWNER-GUIDE.bn.md`](doc/OWNER-GUIDE.bn.md) | মালিকের গাইড (বাংলা) |
| [`doc/ACCOUNTS.md`](doc/ACCOUNTS.md) | Optional Google/Resend customer-account setup |
| [`loadtest/README.md`](loadtest/README.md) | k6 scenarios, safety rules, and measured results |
