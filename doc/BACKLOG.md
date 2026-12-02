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
- The sitemap is HTTP-cached for one hour and admin edits do not purge it. Add an explicit sitemap purge with the Phase 9 cache layer.
- The sitemap category read is a bounded scan of the small categories table. Add an `(active, id)` index only if a shop grows a very large category tree.
- The sitemap is capped at 5,000 product URLs. Add a sitemap index if a catalog can exceed that.
- The sitemap lists active categories even when they currently have no active products. Filter thin/empty categories when a shop grows a deep category tree.
- Uploaded product images are WebP, and the product OG image uses the WebP. Add a JPEG OG variant in the upload pipeline for scrapers that still reject WebP (Phase 10).
- Conversions API matching passes `_fbp`/`_fbc` cookies only. Consider Meta's Parameter Builder if ad click-id attribution needs it.
- The 375 px GUI pass is automated with Chromium, but not with a real screen reader; add a manual screen-reader checklist to the owner guide (Phase 10).

## Phase 8P (UddoktaPay adapter) and 8C (optional accounts)
- See doc/ROADMAP.md for the full requirements of both. They are optional features, off by default.

## Phase 9 (caching, resilience)
- The language cookie MUST be part of the cache key, otherwise a Bangla page can be served to an English visitor.
- Home page queries sections that are not configured and re-parses `home_sections` on every request. Cache it.
- FTS sync is a separate write sequence from the product batch. The admin "reindex search" action repairs drift. Consider including the FTS write in the batch.
- FTS ranking and concurrent sync need a look during the query audit.
- Parent-category price sorts use the `(status, price)` index instead of the category index because of the `IN (parent, children)` list. Re-check with a large catalog.
- Categories with an inactive parent need a decision.
- Consolidate the settings read with the cart/checkout first query; both pages currently make one settings round trip before the client re-prices.
- The no-GET-writes test is file-level. Add a handler-level check so a future GET route cannot hide a write behind a shared helper.
- When D1 fails before pricing, the fallback message lists only "the items in my cart" without names/prices. Show a cached/last-known summary if one is available.
- The admin order list puts the phone filter in the GET URL (browser history, Referer, edge logs). Move filter state to POST/session or an opaque token if edge logs must be PII-free.
- The legacy `idx_orders_status` / `idx_orders_phone` indexes are redundant after the Phase 5 composite keyset indexes. Remove them after confirming production plans.
- The low-stock count reads every tracked variant at or below 5 before filtering the product state. Re-measure on a large catalog or maintain a counter.
- Settings/coupon/preset admin writes do not purge a cached storefront yet because caching is not implemented. Add purge hooks when Phase 9 cache is added.
- The admin Worker-image banner reads the `images` setting on every admin page when `R2_PUBLIC_URL` is unset (one extra row read). Consolidate it with the auth/settings read or cache the resolved image base.

## Phase 10 (packaging)
- The seed has no demo images. Add demo images or document the admin upload step in the owner guide.
- Document the geo dataset refresh step and keep its source/license notice visible to forks.
