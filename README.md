# BD Commerce

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/taxin-404/bdcommerce)

> ### Installing — read this first
>
> **Option A: the one-click button above (tested).** Click it once. Cloudflare makes your own copy of this repository in your GitHub account, creates the database and image storage, and deploys from that copy. You do not need to fork first. Do not fork and then click the button with your fork's address: you would end up with two repositories. The copy is not a linked fork, so to pull updates run this in your copy:
> ```bash
> git remote add upstream https://github.com/taxin-404/bdcommerce.git   # first time only
> git fetch upstream
> git merge upstream/main
> git push
> ```
> **Option B: fork and connect (being tested, it will become the main path).** Fork this repository on GitHub, then in Cloudflare choose Workers & Pages, Create, Import a repository, and pick your fork. The Worker must be named `bdcommerce`, the Build command is `pnpm run build`, and the Deploy command is `pnpm run deploy`. After the first deploy, add the runtime secret `ADMIN_PASSPHRASE` under the Worker's Settings, Variables and Secrets. Updates then come from GitHub's "Sync fork" button. Until the deploy script is updated for this flow, the first deploy may fail at the database step, so use Option A for now.
>
> After either option, open `/admin`, sign in with your passphrase, and finish the setup wizard. Changing shop settings never needs code. Export a backup of your database before updating.

A free-tier, config-driven e-commerce template for small Bangladeshi businesses.
Built with Astro SSR, Hono, D1, and R2 on Cloudflare Workers. It is built for the
way Bangladeshi shops sell: guest checkout with a phone number, cash on delivery,
manual bKash/Nagad payments, Bangla and English, and delivery by district.

**Status:** Phases 0–8A are complete (catalog, admin, checkout, orders, payments,
coupons, courier, fraud controls, launch-critical settings). The order of the
remaining work is in [`doc/ROADMAP.md`](doc/ROADMAP.md).

## What it does today

- **Storefront:** section-based home page, shop with category filter, sorting and
  full-text search (English and Bangla), product pages with variants, cart, and
  checkout. Bangla and English, mobile first, four theme presets.
- **Checkout:** guest checkout with name, phone, and a division → district →
  upazila address. Cash on delivery or manual bKash/Nagad. Order confirmation and
  tracking by order number plus phone.
- **Admin (`/admin`):** setup wizard, products with variants and images,
  categories, orders with a status flow, invoice and packing slip, dashboard,
  coupons, blocklist, and a settings page that changes the shop without a redeploy.
- **Fraud controls:** order limits per phone and per network, a blocklist,
  advance payment for flagged phones, duplicate-TrxID rejection, and optional
  Cloudflare Turnstile.
- **Courier (optional):** send confirmed orders to Steadfast from the admin.
- **Resilience basics:** atomic stock handling, idempotent checkout, and a
  messenger/phone fallback if the database is unavailable.

## Before you launch a real shop

The template is not "finished" until this checklist is done (details in
[`doc/ROADMAP.md`](doc/ROADMAP.md)):

- [ ] Verify the Steadfast integration with real merchant credentials. It has only
      been tested against a stand-in, not the live service.
- [ ] Set a strong `ADMIN_PASSPHRASE` (16+ random characters).
- [ ] Review the delivery zones and the district → zone mapping in Admin → Settings.
- [ ] Decide whether Turnstile is enabled, and review the fraud limits.
- [ ] Run the shop on a staging deployment first: setup wizard, image upload,
      cash-on-delivery and bKash checkout, and a full order lifecycle.
- [ ] Decide how images are served (see "Serving images").
- [ ] Connect a custom domain (needed for page caching later).
- [ ] Set up backups (D1 export and an R2 copy).

## One-click deploy

Click the button above. Cloudflare reads `wrangler.jsonc`, provisions the D1
database and R2 bucket automatically, runs `pnpm run build`, and then runs
`pnpm run deploy`, which applies the database migrations and deploys the Worker.
The template intentionally contains **no resource IDs**, so the generated IDs
belong only to the deploying account and are never committed to this repository.

When the deploy prompts for `ADMIN_PASSPHRASE`, use a random passphrase of at
least 16 characters (for example, `openssl rand -base64 24`). Admin login stays
disabled for missing, short, or placeholder/known-weak values. The repository
pins Node.js with `.node-version` (22.23.4) so the button build does not depend on
the build image's current default.

After the first deploy, open `/admin`, sign in, and finish the setup wizard. No
terminal is needed.

Every push to the production branch deploys again, and migrations run on every
deploy. They are forward-only and safe to repeat.

## Requirements

- Node.js >= 22.23.4
- pnpm
- A Cloudflare account for deployment (not needed for local development)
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

Copy `.dev.vars.example` to `.dev.vars` when you need local secrets, and set a long
`ADMIN_PASSPHRASE` to use the admin. Never commit `.dev.vars`.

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
  Variables and Secrets). It is not requested during the one-click setup.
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
- `/404` — friendly not-found page

Search uses the `product_fts` FTS5 table. Admin product create, update, and delete
rebuild the row for that product, and draft/archived products are removed from the
public index. Admin → Dashboard has a "reindex search" action that rebuilds the
whole index if it ever drifts. Category filters include the selected category plus
its direct children. Pagination is keyset-based (cursor), never `OFFSET`.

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
used at checkout. Both lookups are POST forms, so the phone never appears in
the URL. Both pages are read-only, `no-store`, and `noindex`.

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
- There is no automatic payment verification yet. Payment gateway support is planned
  as an optional adapter (see `doc/ROADMAP.md`).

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

## Themes and home sections

Set `theme.preset` to `clean`, `bold`, `soft`, or `dark` (in `site.config.ts` or in
Admin → Settings). The presets live as CSS-variable sets in `src/themes/`;
`theme.primary`, `theme.accent`, `theme.radius`, and `theme.font` still come from
config and are validated before they reach an inline style.

`settings.home_sections` holds an ordered JSON array, editable in Admin → Settings.
Supported types are `announcement`, `hero`, `categories`, `featured`, `new`,
`banner`, `trust`, `testimonials`, and `faq`. Missing or invalid sections fall back
to the defaults in `src/lib/sections.ts`. Links are restricted to site-relative
paths or `http(s)` URLs.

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
| `pnpm run deploy` | Apply remote migrations and deploy the Worker (use `run`; plain `pnpm deploy` is a different pnpm command) |
| `node scripts/generate-bd-geo.mjs` | Regenerate `src/data/bd-geo.json` from the upstream dataset |

## Secrets and optional settings

`ADMIN_PASSPHRASE` is the only required secret. The one-click form asks for nothing
else. Set it for a deployed shop in the Cloudflare dashboard (Worker → Settings →
Variables and Secrets), and copy `.dev.vars.example` to `.dev.vars` for local use.
Admin session cookies are signed with a key derived from it via HKDF-SHA256 plus a
random per-install salt stored in the D1 `settings` table, so there is no separate
`SESSION_SECRET`.

| Name | Required? | What it does |
| --- | --- | --- |
| `ADMIN_PASSPHRASE` | Yes | Admin login (16+ random characters) |
| `TURNSTILE_SITE_KEY`, `TURNSTILE_SECRET_KEY` | No | Bot protection at checkout; enforced only when both are set |
| `STEADFAST_API_KEY`, `STEADFAST_SECRET_KEY` | No | Courier panel in the admin; hidden when not set |
| `R2_PUBLIC_URL` | No | Serve images straight from R2 (the Admin → Settings image address takes priority) |

To add an optional secret to a deployed shop, use Worker → Settings → Variables and
Secrets and choose the **Secret** type. Secrets survive redeploys; plain variables
declared in `wrangler.jsonc` can be reset by a deploy. Never paste real keys into
issues, commits, or chat.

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
domain is recommended before enabling edge caching (planned for Phase 9), because
the Cache API may not store responses on `*.workers.dev`. Worker code must not
create random values or do async work in the global scope; Cloudflare rejects that
when deployed even though it works locally.

## Project documents

| File | Purpose |
| --- | --- |
| [`AGENTS.md`](AGENTS.md) | Rules for the coding agent (constraints, stack, workflow) |
| [`doc/ROADMAP.md`](doc/ROADMAP.md) | Current order of work and the launch checklist |
| [`doc/PLAN.md`](doc/PLAN.md) | The original phased build plan |
| [`doc/DECISIONS.md`](doc/DECISIONS.md) | Choices made during the build |
| [`doc/BACKLOG.md`](doc/BACKLOG.md) | Deferred items, tagged by phase |
| [`doc/IDEAS.md`](doc/IDEAS.md) | Ideas that are not scheduled yet |
