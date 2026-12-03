#!/usr/bin/env bash
# Merge template updates into a deployed fork without replacing its own
# wrangler.jsonc resource IDs or site.config.ts changes.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  echo "Run this from the repository root." >&2
  exit 1
fi

if [ -n "$(git status --porcelain)" ]; then
  echo "Commit or stash local changes before syncing." >&2
  exit 1
fi

if ! git remote get-url upstream >/dev/null 2>&1; then
  git remote add upstream https://github.com/taxin404/bdcommerce.git
fi

git fetch upstream
git merge upstream/main

cat <<'EOF'

Merge finished. Resolve any conflicts in site.config.ts, then:
  pnpm typecheck && pnpm test && pnpm build
  git push
Cloudflare redeploys the production branch automatically. Back up D1/R2 first.
EOF
