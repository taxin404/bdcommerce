# AGENTS.md — BD Commerce Template

Read this file first in every session. Then read `doc/PLAN.md` and work on **one phase at a time**.

## Repository

- Canonical template: <https://github.com/taxin404/bdcommerce>. Keep the repository public so Workers Builds can import a fork (and the optional Deploy to Cloudflare button works).
- Deployed shops are forks. Pull template updates with GitHub's **Sync fork** (`Update branch`); Cloudflare redeploys on every push to the production branch. Keep business-specific changes in `site.config.ts` and the `settings` table.
- Work on one `phase-N` branch per phase. Never commit real Cloudflare resource IDs or secrets.

## Dependency release age

- pnpm applies a release-age cooldown to newly published versions. Never bypass it with `minimumReleaseAgeExclude`.
- Choose a version that is old enough to clear the cooldown, and pin runtime-sensitive packages exactly when required (`hono` is `4.13.18`, no `^`).

## What this project is

A reusable, config-driven e-commerce template for small Bangladeshi businesses (any business type:
clothing, food, electronics, baby items, digital goods...). Each business forks the repo and deploys
to its own Cloudflare account on the **free tier**. No monthly cost is a hard requirement.

## Hard constraints (never violate)

1. **Cloudflare free tier only.** No paid products, no external paid services in the default setup.
   Allowed bindings: Workers (+ static assets), D1, R2, KV (sparingly), Turnstile.
2. **Workers Free = ~10 ms CPU per request and 100k requests/day.**
   - No heavy CPU work in request handlers: no bcrypt/argon2, no big JSON transforms, no image processing in the Worker.
   - Prefer serving images straight from R2 via `R2_PUBLIC_URL` (public bucket or custom domain) so they don't use Worker requests.
   - One-click default: when `R2_PUBLIC_URL` is unset, serve images through a Worker route `/img/*` with `Cache-Control: public, max-age=31536000, immutable`, and show an admin banner recommending R2 public access.
   - Always upload three sizes (thumb 400 px, md 800 px, full 1600 px) so listing pages load tiny images.
3. **D1 free plan enforces daily limits: 5 million rows read and 100,000 rows written per day** (queries fail when exceeded; resets 00:00 UTC = 06:00 Bangladesh time). Index writes count as rows written.
   - Every WHERE/ORDER BY column used on a hot path must be indexed.
   - No full table scans, no `LIKE '%x%'` on big tables (use FTS5), no N+1 queries, no `COUNT(*)` on every request.
   - Use keyset pagination (`WHERE id < ? ORDER BY id DESC LIMIT ?`), not OFFSET.
   - A product page should cost ≤ ~6 queries; a listing page ≤ ~4.
   - Use `db.batch([...])` for multi-statement writes (it is transactional).
4. **Worker bundle size is small on the free plan.** Prefer light dependencies. Check bundle size after adding a package.
5. **Never trust the client.** Cart lives in localStorage, but prices, stock, shipping fee and coupons are
   recalculated on the server at checkout.
6. **Secrets** live in `.dev.vars` (git-ignored) locally and in the Cloudflare dashboard for deployed shops. Never commit secrets. Never log PII (phone numbers, addresses) beyond what is needed.

## Resilience rules (target: 500-1,000 visitors, shop stays up)

No free host can promise zero downtime, so the goal is graceful degradation. The realistic failure modes are: daily
quota exhausted, a traffic spike hammering D1, or one failing request. Design for all three.

1. **Cache-first reads.** Anonymous GET pages/API responses are cached (Cache API on custom domains; short in-isolate
   memory cache as fallback on `*.workers.dev`) with stale-while-revalidate, and purged on admin writes.
2. **Zero D1 writes on GET.** No view counters, no analytics rows, no sessions in the DB (sessions are signed cookies,
   carts are localStorage). Writes are reserved for orders, admin changes, and failed-login tracking.
3. **Catalog snapshot in R2.** Every admin save rewrites `snapshot/catalog-<random-id>.json` (via `waitUntil`, max 400 products because waitUntil work still counts toward the 10 ms CPU limit). If D1 errors
   (quota or outage), the Worker serves the catalog from the snapshot in read-only mode and shows a banner.
4. **Degraded checkout.** If order creation fails because D1 is unavailable, show an "Order via Messenger/WhatsApp"
   fallback with the cart summary prefilled, so no sale is lost.
5. **Idempotent checkout.** The client sends a unique `idempotency_key`; retries and double taps on slow networks never
   create duplicate orders.
6. **Fail-soft integrations.** Pixel, Conversions API, courier, and Turnstile-verification outages must never block
   browsing; use `waitUntil` for non-critical work and timeouts on every external call.
7. **Cheap health endpoint.** `/api/health` makes no D1 write and is safe for an external uptime monitor.
8. **Friendly errors.** Every failure shows a clear Bangla/English message with retry, never a raw error page.

## Deploy rules (fork and connect)

The primary install path is **fork the repo on GitHub, then connect the fork in Cloudflare** (Workers & Pages → Create → Import a repository), used by non-developers with no terminal. A **Deploy to Cloudflare** button remains as an alternative that creates a separate copy (no Sync fork):
`https://deploy.workers.cloudflare.com/?url=https://github.com/taxin404/bdcommerce`

1. The repo stays **public** and the app stays a **Workers** app (neither the button nor Workers Builds supports Pages). The dashboard Worker name should match `name` in `wrangler.jsonc` (`bdcommerce`). The official rule and error are in <https://developers.cloudflare.com/workers/ci-cd/builds/troubleshoot/#workers-name-requirement>; on Wrangler v3+ Workers Builds overrides a mismatch with `WRANGLER_CI_OVERRIDE_NAME` and may open a PR to align the config, so matching avoids that.
2. `wrangler.jsonc` declares the D1 binding `DB` and R2 binding `IMAGES` **without resource IDs**, so the first deploy auto-provisions them.
   **Never commit real database IDs or bucket IDs.**
3. `package.json` has `build` and `deploy` scripts; Workers Builds runs `pnpm run build` and then `pnpm run deploy` (`node scripts/deploy.mjs`). The deploy script checks whether the D1 database exists: if it does, it applies migrations (`wrangler d1 migrations apply DB --remote`) and then runs `wrangler deploy`; if it does not, it runs `wrangler deploy` first (auto-provisioning D1 and R2) and then applies the migrations. It stops with a non-zero exit code if the existence check fails for any reason other than "not found", or if a migration or the deploy fails. It writes no account or resource IDs and is safe to rerun. The agent never runs these commands directly.
4. **Migrations may run before the new code goes live.** Every migration must stay compatible with the previously deployed code: additive only (new tables, columns, indexes, triggers, or data backfills), with **no drops or renames in the same release**. Remove an old column or table only in a later release, after the code that used it is gone.
5. `.dev.vars.example` lists every secret with a comment. **`ADMIN_PASSPHRASE` is the only required secret** and is added as a **runtime secret** under Worker → Settings → Variables and Secrets, not as a build variable.
   Everything else (Turnstile, courier keys, Conversions API token) is optional and the app must start and work without it.
   The session HMAC key is derived from `ADMIN_PASSPHRASE` (HKDF) plus a random per-install salt stored in `settings`.
6. After deploy, **no CLI step may be required.** Business info, theme, payment numbers, delivery fees, and business presets (demo data)
   are all done in the browser through the first-run setup wizard in `/admin`.
7. Keep business-specific changes in `site.config.ts` and the `settings` table so GitHub **Sync fork** (`Update branch`) rarely conflicts; Cloudflare redeploys on every push to the production branch.

## Stack (decided — do not swap without asking)

- Astro (SSR) with `@astrojs/cloudflare` adapter, TypeScript strict
- Tailwind CSS, Preact islands for interactive parts (cart, checkout, admin tables)
- API: Hono app (routes in `src/api/`) mounted in Astro at `src/pages/api/[...route].ts`; `@hono/zod-validator` for input validation; admin auth is middleware on `/api/admin/*`
- D1 (SQLite) + Drizzle ORM + SQL migrations in `/migrations`
- R2 for product images
- Zod for validation
- Vitest for unit tests (pricing, validation, phone/address helpers)
- `wrangler.jsonc` for config; `pnpm` as package manager

**Before using any Cloudflare / Astro / Drizzle / Hono API, check the current official docs with Context7**
(`npx ctx7@latest library <name> "<topic>"`, then `npx ctx7@latest docs <id> "<topic>"`) or the official docs site.
Do not rely on memory for adapter options, binding syntax, or wrangler config — they change often.

## Conventions

- Money: integer BDT taka everywhere. Format only at the UI layer. Round with `Math.round`.
- All user-facing strings go through the i18n helper (`bn` and `en`). Never hardcode UI text in components.
- All business-specific values (name, logo, colors, currency, delivery fees, payment methods, social links)
  come from `site.config.ts` and the `settings` table. Never hardcode a business name or color.
- Phone numbers: validate with `^(?:\+?88)?01[3-9]\d{8}$`, normalize to `01XXXXXXXXX` before storing.
- Dates stored as ISO strings in UTC (`TEXT`), displayed in `Asia/Dhaka`.
- File names kebab-case, components PascalCase, DB columns snake_case.
- Small focused files. No file over ~300 lines without a reason.
- Every API endpoint: validate input with Zod, return `{ ok: true, data }` or `{ ok: false, error }`, correct HTTP status.
- Admin auth is one Hono middleware on `/api/admin/*`; admin pages reuse the same session check. Never check auth ad hoc inside a handler.

## Commands

```bash
pnpm install
pnpm dev                 # local dev with local D1/R2 emulation
pnpm typecheck           # must pass before every commit
pnpm test                # vitest
pnpm build
pnpm db:generate         # drizzle-kit generate migration
pnpm db:migrate:local    # wrangler d1 migrations apply --local
```

(If a script does not exist yet, create it in Phase 0.)

## Workflow rules for the agent

- Read `AGENTS.md`, then `doc/PLAN.md`, `doc/DECISIONS.md` and `doc/BACKLOG.md` at the start of every session. Do not change anything recorded in `DECISIONS.md` without asking me.
- At the end of every phase, append your rulings to `doc/DECISIONS.md` and your deferred items to `doc/BACKLOG.md`, each tagged with the phase that should handle it. Delete backlog items you finished. Put ideas that are not in the current phase in `doc/IDEAS.md`.
- Work on **one phase** of `doc/PLAN.md` per session. Do not start the next phase unless asked.
- Start by stating a short plan, then implement. Prefer small, reviewable diffs.
- After each phase: run `pnpm typecheck && pnpm test && pnpm build`, fix errors, then summarize what changed and
  what to manually test. Do not claim something works without running it.
- Do not add features that are not in the current phase. Put ideas in `doc/IDEAS.md` instead.
- Do not add paid services, analytics SDKs, or heavy UI libraries.
- When unsure about a requirement, ask one concise question instead of guessing.
- Commit message style: `phase-N: short description`.

## Superpowers skills

This project uses the Superpowers skills. This file and the current task prompt take priority over any skill's default workflow. If a skill conflicts with them, follow AGENTS.md and the prompt, and tell me about the conflict.
- Brainstorming: do not run it for work already covered by doc/ROADMAP.md, doc/PLAN.md or the task prompt (the written plan is the design). Use it only for new ideas outside the roadmap, asking one question at a time.
- Plans and specs: the short plan I ask for in each prompt is the plan. Do not write separate plan, spec or design files into the repo unless I ask. If I do, put them in doc/specs/.
- Worktrees: work in the repo folder on the task branch. Create temporary git worktrees only when a task asks for them, and remove them afterwards.
- Finishing a branch: never choose merge, PR, keep or discard on your own. Follow the task prompt: merge only when it authorizes the merge; otherwise commit, push the branch and stop. Never delete branches or worktrees outside the task.
- Keep using verification before completion (real command output), systematic debugging, TDD for logic, and one fresh reviewer sub-agent per phase. Do not launch more sub-agents than needed.

## Cloudflare access (test account only)

Always run `npx wrangler whoami` before any remote command in a session. Stop and tell me unless it lists exactly one account, named `tes1ing`. Never put an account ID in any committed file.

Read-only remote commands are allowed anywhere in the account: `wrangler whoami`, `tail`, `deployments list`, `versions list`, `d1 list`, `d1 execute bdcommerce-db --remote` with SELECT statements only, and reading R2 objects. Never print secrets or personal data from the database; mask phone numbers and addresses in reports.

Full access is allowed only to throwaway CI resources whose names start with `bdcommerce-ci-`: one Worker, one D1 database, and one R2 bucket. That covers create/deploy, applying migrations, D1 writes and queries, R2 put/delete, and deleting those resources when the test is finished. Check every name before using it.

Never touch the Worker `bdcommerce-test`, the database `bdcommerce-db`, or the bucket `bdcommerce-images` except to read. Never run `wrangler login`, `logout`, `secret`, or `kv`. Never edit resource names or IDs in `wrangler.jsonc` and never commit real account or resource IDs.

The CI config is a local, git-ignored `wrangler.ci.jsonc` whose Worker, database, and bucket names all start with `bdcommerce-ci-` and which contains no resource IDs. Show the complete file and check every name before using it. Delete every `bdcommerce-ci-*` Worker, database, and bucket you created afterwards. Production changes still happen only by merging to `main`.
