# Customize the shop

Read [`AGENTS.md`](../AGENTS.md) and the relevant owner guide first. Keep business
values in `site.config.ts` and the `settings` table, not in components or SQL.
That keeps GitHub **Sync fork** updates clean.

## Where a value belongs

| Kind of value | Where | Survives a template update |
|---|---|---|
| Shop name, logo, theme, delivery fees, payment numbers, social links | `site.config.ts` + Admin → Settings (settings table wins) | Yes |
| Products, categories, variants, images, coupons, orders | D1 / Admin | Yes |
| Secrets (passphrase, Google/Resend/UddoktaPay/courier keys) | Cloudflare Worker secrets + local `.dev.vars` | Yes, never commit |
| Optional settings such as the image domain | Admin → Settings or Worker variables | Yes |
| Template code, new sections/themes | Repository code | May conflict; keep it minimal |

## First-run setup

1. Deploy (fork-and-connect is the recommended path in the README).
2. Add `ADMIN_PASSPHRASE` as a runtime secret.
3. Open `/admin` and finish the wizard: name, logo, theme, contact, payment
   numbers, delivery zones, and the first category.
4. Optional: apply a business preset, then delete/replace the demo products.

## Brand, theme, and home page

- `site.config.ts` holds `name`, `tagline`, `logo`, `theme`, `locale`, `currency`,
  `features`, `contact`, `social`, `pages`, and default business values.
- `theme.preset` is `clean`, `bold`, `soft`, or `dark`. Preset CSS variables live in
  `src/themes/`; `primary`, `accent`, `radius`, and `font` are validated.
- Admin → Settings edits the same values at runtime and writes JSON rows to the
  `settings` table. Invalid rows are ignored instead of breaking the storefront.
- `settings.home_sections` is an ordered list. Supported types:
  `announcement`, `hero`, `categories`, `featured`, `new`, `banner`, `trust`,
  `testimonials`, and `faq`. One invalid entry is dropped, not the whole page.

To add a section type:

1. Add a component in `src/components/home/`.
2. Add its type and default entry in `src/lib/sections.ts`.
3. Render it in `src/components/home/HomeSections.astro`.
4. Add the label/translations and an admin option.

To add a theme preset:

1. Add a CSS-variable file in `src/themes/`.
2. Register it in `src/themes/index.css` and `themePresetSchema`.
3. Add the admin label and a WCAG AA contrast test.

## Catalog and variants

- Categories support one level of children. A parent category page includes its
  active children.
- Products are draft/active/archived; only active products appear in the shop.
- Variants carry stock, optional price override, SKU, and free-form options such as
  size/colour or weight.
- Images are compressed in the browser to three WebP sizes. Set an image address in
  Admin → Settings (custom domain recommended) so images bypass the Worker.
- Presets in `src/presets/` are add-only: they create categories/products by slug
  and never overwrite an existing owner product.
- Keep a product at `track_stock = 1` unless it is made to order; stock is decremented
  atomically at checkout.
- The demo seed has no images. Upload images from the product editor after applying a
  preset; see the owner guide.
- Bangladesh geo data is regenerated with `node scripts/generate-bd-geo.mjs` from the
  pinned MIT `nuhil/bangladesh-geocode` dataset. The source, commit, license, and
  copyright notice stay in `src/data/bd-geo.LICENSE`; keep them visible in forks.

## Delivery, payments, and fraud

- Delivery zones and the district → zone map are editable in Admin → Settings. The
  server validates the division → district → upazila hierarchy; unknown values are
  rejected.
- COD and manual bKash/Nagad are built in. Wallet orders wait for admin verification;
  duplicate TrxIDs are rejected.
- Optional UddoktaPay: set `UDDOKTAPAY_API_KEY` as a Worker secret, put the panel
  URL in Admin → Settings, and enable it. See the Phase 8P notes in
  `doc/DECISIONS.md`. Abandoned gateway orders reserve stock until cancelled; live
  sandbox verification is still a backlog item.
- Fraud limits (orders per phone/network, blocklist, advance payment) are in
  Admin → Settings. Some mobile customers share a carrier IP; raise the network limit
  if real buyers are blocked.
- Turnstile is optional and enforced only when both Turnstile keys are set.

## Optional customer accounts

Accounts are off by default. The setup for Google OAuth and Resend magic links is in
[`doc/ACCOUNTS.md`](ACCOUNTS.md). Keep the Google client secret and Resend key in
Worker secrets. Without them the login page stays hidden or shows “not configured”,
and guest checkout continues to work.

## SEO, Pages, and Facebook

- Set the canonical origin by deploying on the final domain. Sitemap, canonical,
  hreflang, and OG URLs use the request origin.
- Edit About/Delivery/Returns text in Admin → Settings. They are stored as plain
  text and rendered escaped.
- Meta Pixel runs only when a numeric Pixel ID is set and the visitor is not on
  `/account`. The Conversions API additionally needs `FB_CAPI_ACCESS_TOKEN` and
  `tracking.capi = true`; it is fail-soft.
- Filtered/search shop URLs are `noindex`; category-only pages are indexable.

## Local development

```bash
pnpm install
pnpm db:migrate:local
pnpm db:seed            # local demo catalog only
pnpm dev
pnpm typecheck && pnpm test && pnpm build
```

Use `.dev.vars` for local secrets (git-ignored). Never put real secrets in
`site.config.ts`, `wrangler.jsonc`, tests, or commits.

## Free-tier choices

- Keep images on R2 public/custom domain; `/img/*` is a Worker request.
- Keep catalog pages cache-first; the page cache saves D1 reads and CPU, not Worker
  request count.
- Keep queries indexed and paginated; a product page should stay near 4–6 queries.
- The daily Worker/D1 limits are shared by the whole Cloudflare account. See
  [`loadtest/README.md`](../loadtest/README.md) and the measured numbers in
  `doc/DECISIONS.md`.
