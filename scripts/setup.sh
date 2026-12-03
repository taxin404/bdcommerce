#!/usr/bin/env bash
# Optional CLI install path. The recommended path is fork-and-connect in the
# Cloudflare dashboard; see README.md. This script never writes resource IDs and
# never asks for secrets. Run it after `wrangler login` on your own account.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! command -v pnpm >/dev/null 2>&1; then
  echo "pnpm is required: https://pnpm.io/installation" >&2
  exit 1
fi

echo "Installing dependencies..."
pnpm install

echo "Building..."
pnpm build

echo "Deploying and applying migrations..."
# scripts/deploy.mjs deploys first when D1 does not exist yet (Wrangler
# auto-provisions D1/R2 from the ID-free bindings), then applies migrations.
pnpm run deploy

cat <<'EOF'

Deploy finished. Next:
1. Open Worker -> Settings -> Variables and Secrets and add ADMIN_PASSPHRASE
   as a runtime secret (16+ random characters).
2. Open /admin, sign in, and finish the setup wizard.
3. Optional integrations: see README.md, doc/ACCOUNTS.md and doc/CUSTOMIZE.md.
EOF
