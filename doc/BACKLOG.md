# Backlog

Items deferred from earlier phases. Each one is tagged with the phase that should handle it.
At the end of every phase, the agent appends its deferred items here. When an item is done, delete it.
The current order of work is in doc/ROADMAP.md (Phase 8 is split into 8A launch-critical, 8B polish, 8P UddoktaPay, 8C accounts).

## Before real launch
- BEFORE REAL LAUNCH: verify the Steadfast integration with real merchant credentials (create a test parcel, refresh its status). Replace the community-doc assumptions in DECISIONS.md with the official docs from the Steadfast merchant dashboard. Decide whether to send delivery_type.
- BEFORE REAL LAUNCH: set the image address (custom-domain R2 URL for production; r2.dev only for testing) and run the Settings “Test” against a real stored image.
- BEFORE REAL LAUNCH: decide whether Turnstile is enabled, review the fraud limits, and set a strong ADMIN_PASSPHRASE (16+ random characters).
- BEFORE REAL LAUNCH: run the GUI test on the deployed shop (setup wizard, image upload, COD and bKash checkout, order lifecycle).
- Share previews: serve JPEG (or PNG) versions of product images for og:image so Facebook, Messenger and WhatsApp previews work (WebP may not render); verify with Facebook's Sharing Debugger.

## Phase 8A (launch-critical, deferred follow-ups)
- Nagad mobile dial link is deliberately omitted because no official nagad.com.bd page documents the USSD code. Add it only after an official source is found and record the URL in DECISIONS.md.
- Wallet QR replacement leaves the previous R2 object orphaned. Add best-effort cleanup after the settings row commits (Phase 9 cache/purge work is a good place).
- Logo and wallet QR URLs are frozen at upload time. Store the R2 key (or `/img/...`) and resolve the base at render, or rewrite both URLs when the image address changes.
- The image-address “Test” success path cannot be exercised locally because the setting rejects localhost; verify it once with a real public R2 URL before launch.

## Phase 8B (polish, SEO, reach) — deferred follow-ups
- The sitemap is HTTP-cached for one hour and admin edits do not purge it. Add an explicit sitemap purge in Phase 10 if owners need edits visible sooner.
- The sitemap is capped at 5,000 product URLs. Add a sitemap index if a catalog can exceed that.
- Uploaded product images are WebP, and the product OG image uses the WebP. Add a JPEG OG variant in the upload pipeline for scrapers that still reject WebP (Phase 10).
- Conversions API matching passes `_fbp`/`_fbc` cookies only. Consider Meta's Parameter Builder if ad click-id attribution needs it.
- The 375 px GUI pass is automated with Chromium, but not with a real screen reader; add a manual screen-reader checklist to the owner guide (Phase 10).

## Phase 8P (UddoktaPay adapter) — deferred follow-ups
- Verify against a real UddoktaPay sandbox/panel: create a charge, complete a sandbox payment, return with an invoice id, receive a webhook, and run the admin re-check. No real key or panel URL was available in the implementation session.
- Abandoned gateway orders reserve stock until the owner cancels them; there is no cron/auto-expiry. Add a free lazy-expiry or explicit auto-cancel policy if real traffic makes stock lockup a problem.
- If `checkout-v2` fails after the order is created, the order stays pending with no payment URL. Add an admin “retry payment link” action so the owner can recover without cancelling and asking the customer to re-order.
- Gateway paid orders do not send a server-side Meta Conversions API Purchase event; only the browser Pixel fires after the paid confirmation. Decide whether to dispatch CAPI from the verified return/webhook path.
- The adapter assumes the UddoktaPay panel is configured for BDT; no currency field is sent in checkout-v2. Confirm the panel currency on the live sandbox before launch.

## Phase 8C (optional accounts)
- See doc/ROADMAP.md. Optional feature, off by default.

## Phase 9 (caching, resilience) — deferred follow-ups
- The public snapshot is created/refreshed only by admin writes. On an existing deployment, save Settings once after enabling Phase 9; add an explicit admin "rebuild snapshot" action in Phase 10 if owners need it without editing content.
- A seed or direct SQL bulk import does not rewrite the snapshot. Document/automate this in Phase 10.
- Page-cache purge is best-effort per isolate; another edge location can show the previous page for up to the 2-minute stale window. Accepted for the free plan.
- FTS ranking was not changed; only the delete+insert atomicity was fixed. Revisit ranking and concurrent sync under real search traffic.
- Product/variant writes and the FTS sync are still separate transactions; a failed sync can leave a stale search row until the admin reindex action. Include the FTS row in the product batch in a future phase.
- When D1 fails before pricing, the fallback message lists only "the items in my cart" without names/prices. Show a cached/last-known summary if it is worth the complexity.
- The legacy `idx_orders_status` / `idx_orders_phone` indexes are deferred: negligible write cost; revisit with the payment_method migration.
- The low-stock count reads every tracked variant at or below the threshold; measured 1,766 candidates on 5,000 synthetic products. Maintain a counter only if a real catalog makes it hot.
- Parent-category price sorting uses the global `(status, price)` index and filters the category while walking it (no temp sort); re-check only if a very small category sits inside a very large active catalog.
- The admin Worker-image banner still reads the `images` setting on every admin page when `R2_PUBLIC_URL` is unset (one extra row read). Consolidate/cache it in Phase 10.

## Phase 10 (packaging)
- Run the fork-and-connect flow on a genuinely fresh Cloudflare account: fork, import, first provision, add `ADMIN_PASSPHRASE`, finish the setup wizard. The code is ready but this account-level test was not possible here.
- The seed has no demo images. Add demo images or document the admin upload step in the owner guide.
- Document the geo dataset refresh step and keep its source/license notice visible to forks.
- The sitemap is HTTP-cached for one hour and admin edits do not purge it; add an explicit purge if owners need immediate updates.
- The sitemap is capped at 5,000 product URLs; add a sitemap index for larger catalogs.
- Product OG images are WebP; add a JPEG variant for scrapers that reject WebP, and verify with Facebook/WhatsApp.
- Add the manual screen-reader checklist to the owner guide; the automated 375 px pass is not a screen-reader test.

## Phase 8C (optional customer accounts) — deferred follow-ups
- Google OAuth and Resend delivery are verified end to end on `bdcommerce-test`; Resend currently uses `onboarding@resend.dev`, which only sends to the Resend account owner. Verify a sending domain and change the from address before enabling magic links for arbitrary customers.
- Customer sessions are stateless, so sign-out clears only the current browser. Add a server-side revocation/version mechanism if account theft or forced logout becomes a requirement.
- Saved addresses are free-text for division/district/upazila. Add the same `bd-geo` validation/cascading selects used by checkout before relying on them for delivery.
- Checkout prefills the default address but does not save a new checkout address to the account. Add an optional "save this address" flow.
- Add account deletion/data export and a retention policy; currently customer/order/address rows are kept indefinitely.
- Email login tokens are cleaned up best-effort on new requests. Add a bounded cleanup job or admin action if the table grows.
- Add a Google OIDC nonce as well as state if the OAuth client is ever used for high-assurance identity.

## Phase 10A (load tests) — deferred follow-ups
- The per-IP fraud limit (50 orders/24 h) is not atomic across isolates. A 1,000-VU spike created 100 orders from one IP before `countRecentIpOrders` caught up; the first checkout-race attempt then saw 429 on all 120 requests. Add an atomic D1 guard or a stricter pre-check, while keeping the CGNAT trade-off in mind.
- Checkout-only CPU time measured p50 5.236 ms / p99 63.329 ms in the 128-request race window, with no CPU-limit errors. The throwaway account's plan was not verified; if it is Workers Free, 63.329 ms exceeds the 10 ms CPU ceiling. Verify the plan/metric, then profile cold-isolate checkout crypto/Zod/HMAC work and consider a cheaper request hash or lazy order-token creation.
- k6 v1.4.2's end-of-test summary omitted p99 even with a p99 threshold. Main-run p99 in the report is sampled from `wrangler tail` (2%) and race p99 is bounded by the observed maximum. Add a raw JSON output or custom summary if exact p99 is needed for every run.
- The request/row extrapolation excludes browser image requests. Measure a real-browser session with and without `R2_PUBLIC_URL` before using the table for an owner-facing capacity claim.
