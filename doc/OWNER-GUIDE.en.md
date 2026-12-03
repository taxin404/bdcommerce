# Owner guide (English)

A practical guide for running a BD Commerce shop without a terminal. Developer
customization is in [`CUSTOMIZE.md`](CUSTOMIZE.md).

## 1. First deploy

1. Fork `taxin404/bdcommerce` on GitHub (or use the Deploy to Cloudflare button).
2. In Cloudflare, create a Worker from the fork: **Workers & Pages → Create →
   Import a repository**.
3. Build command: `pnpm run build`. Deploy command: `pnpm run deploy`.
4. After the first deploy, open **Worker → Settings → Variables and Secrets** and
   add `ADMIN_PASSPHRASE` as a **secret** (16+ random characters).
5. Open `https://<your-worker>/admin`, sign in, and finish the setup wizard.

The first deploy creates D1 and R2 automatically from the config. You do not need
to paste resource IDs.

## 2. Setup wizard

Enter the shop name, logo, theme, phone/email/address, bKash/Nagad numbers,
delivery zones/fees, and the first category. You can change all of it later in
**Admin → Settings**. A business preset can add demo categories/products; delete
what you do not need.

## 3. Admin basics

- **Dashboard:** today/this-week orders, pending work, gross revenue, cash collected
  (paid only), and low stock.
- **Products:** create/edit products, variants, SKU, stock, price, images, featured
  flag, and draft/active/archived status.
- **Categories:** parent/child categories and display order.
- **Orders:** filter, open an order, move pending → confirmed → shipped → delivered,
  cancel/return (restores stock and releases a coupon), print invoice/packing slip,
  block/flag a phone, send to Steadfast if configured, verify wallet payments.
- **Coupons:** percent/fixed, minimum subtotal, usage cap, start/end, active.
- **Blocklist:** blocked and flagged phone numbers.
- **Settings:** business, theme, images, delivery zones, payments, accounts, fraud,
  tracking, contact, social, and policy pages.

## 4. Taking orders

Customers check out as guests with name, phone, and a full address. The server
recalculates prices, stock, shipping, and coupons; client-side prices are ignored.
Cash on delivery is the default. bKash/Nagad manual payments wait as **pending
verification** until you check your wallet app and press Verify.

For a wallet payment: open the order, compare the sender number, TrxID, and amount,
then Verify or Reject. Duplicate TrxIDs are rejected. A rejected payment can be
re-verified if the customer corrects the reference.

If the database is unavailable, checkout shows a Messenger/WhatsApp/phone fallback
with the cart summary; the order is not created automatically.

## 5. Delivery and courier

Set zones and fees in **Settings**. Every district maps to a zone; unmapped
districts use the fallback. The customer's fee is stored with the order and never
changes later.

Steadfast is optional. Add `STEADFAST_API_KEY` and `STEADFAST_SECRET_KEY` as Worker
secrets; confirmed orders then show a courier panel. Courier failure never blocks
the storefront. Verify the live Steadfast integration with real credentials before
depending on it.

## 6. Optional UddoktaPay

UddoktaPay is off by default.

1. Create an API key in the UddoktaPay panel.
2. Add it as the Worker secret `UDDOKTAPAY_API_KEY`.
3. Put the panel URL in **Settings → Payments → UddoktaPay** and enable it.
4. Test a sandbox payment before using it live.

The customer is redirected to the gateway; the order is marked paid only after the
server verifies the invoice, amount, and order number. Abandoned gateway orders keep
their stock reserved until you cancel them, so cancel stale ones.

## 7. Optional customer accounts

Accounts are off by default; guest checkout remains available.

- **Google:** follow [`ACCOUNTS.md`](ACCOUNTS.md), then paste the OAuth client ID in
  Settings and set `GOOGLE_CLIENT_SECRET` as a Worker secret.
- **Email magic links:** use a verified Resend sender and set `RESEND_API_KEY`.
  Resend’s `onboarding@resend.dev` test sender only delivers to the Resend account
  owner; verify a domain for real customers.
- Customers can see their orders and save addresses. Linking an old order always
  needs the order number and the phone used at checkout, never the phone alone.

## 8. Images, domain, and cache

- Upload images in the product editor; the browser makes thumb/md/full WebP sizes.
- For production, set an **Image address** in Settings to a public R2/custom image
  domain. This keeps image requests off the Worker. r2.dev is for testing only.
- Connect a custom domain in Cloudflare for the shared page cache. On
  `*.workers.dev` the shop uses a smaller in-isolate memory cache.
- Static assets and public R2 images do not count as Worker requests. Cached HTML
  still invokes the Worker to check the cache.

## 9. Free-tier limits and what to do

Free plan (shared by the whole Cloudflare account, not per shop):

- 100,000 Worker requests/day and about 10 ms CPU/request.
- D1: 5 million rows read/day and 100,000 rows written/day.
- KV is used sparingly; R2 may require a payment method on file.

The measured load test used 40,968 Worker requests, 230,260 D1 rows read, and 1,800
rows written for a mixed browse/spike/checkout run; see
[`loadtest/README.md`](../loadtest/README.md) and `doc/DECISIONS.md`. A normal
1,000-visitor day is far below the limits; a 5,000-visitor day approaches roughly
half the Worker request budget.

If you hit a daily limit: the shop shows friendly errors/degraded pages; wait for
06:00 Bangladesh time (00:00 UTC), or upgrade to **Workers Paid** (about $5/month)
to remove the daily caps. Check Cloudflare → Workers & Pages → your Worker → Metrics
and D1 → Metrics for the real numbers.

## 10. Backups

- **D1:** use Cloudflare D1 → your database → **Export** (or Time Travel for a
  point-in-time restore). Keep a copy outside Cloudflare.
- **R2:** copy product/brand objects to another bucket or local storage with
  `rclone` or the dashboard.
- **Config:** keep `site.config.ts` in your fork and a copy of your settings.
- Before a template update, back up D1/R2, then use **Sync fork → Update branch**.
  Conflicts should be limited to files you intentionally changed.

## 11. Smoke test after changes

1. Open `/`, `/shop`, a product, and switch bn/en.
2. Add to cart; change quantity; refresh; confirm the cart remains.
3. Place a COD order; verify stock decreases and the confirmation works.
4. Place a bKash order; verify it is pending, then verify/reject in admin.
5. Check `/track` with the order number + phone.
6. Upload/replace an image and confirm it renders.
7. Check `/sitemap.xml`, `/robots.txt`, and a product share preview.
8. If accounts are on: sign in, save an address, claim an order, sign out.
9. If UddoktaPay is on: sandbox pay, return, and confirm the order becomes paid;
   try an invalid/mismatched callback.
10. Check `/api/health` and the Worker/D1 metrics.

## 12. Screen-reader and keyboard checklist

Before launch, ask someone to try the shop with a screen reader (NVDA, VoiceOver,
or TalkBack) and a keyboard only:

- Tab through the header, search, product cards, variant selector, cart, checkout,
  and admin forms. Focus is always visible and never traps.
- Product names, prices, stock state, and form errors are announced; the mini-cart
  and tracking/order results use live regions.
- Add-to-cart and language changes are announced; images have useful alt text or are
  decorative.
- Checkout errors are announced and the first invalid field is focused.
- Colour contrast remains readable in the chosen theme; do not rely on colour alone
  for stock/payment status.
- The admin order, product, and settings screens are usable at 200% zoom.

The automated 375 px Chromium pass does not replace a real screen-reader test.

## 13. Troubleshooting

| Problem | What to do |
|---|---|
| Admin login says not configured | Add `ADMIN_PASSPHRASE` as a runtime secret, not a build variable |
| First deploy fails at the database | Deploy command must be `pnpm run deploy` |
| Images broken | Check the image address; use `/img/...` fallback or a public R2 URL |
| Customers get rate-limited | Raise the per-network limit in Settings; carrier IPs are shared |
| Wallet payment not verified | Check sender, TrxID, amount; use Re-check payment |
| Google login fails | Redirect URI must exactly match `/api/account/google/callback`; app must be In production |
| Magic link not received | Resend key/sender; test sender only emails the account owner |
| Quota exhausted | Wait for 06:00 Dhaka or upgrade to Workers Paid |

More: [`CUSTOMIZE.md`](CUSTOMIZE.md), [`ACCOUNTS.md`](ACCOUNTS.md),
[`../README.md`](../README.md), and [`ROADMAP.md`](ROADMAP.md).
