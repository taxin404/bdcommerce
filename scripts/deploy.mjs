#!/usr/bin/env node
// Deploy entry point for Workers Builds (`pnpm run deploy`).
//
// The D1 database is created by Wrangler's automatic provisioning on the first
// `wrangler deploy`. This script decides the safe order:
//   - database exists  -> apply migrations, then deploy the Worker
//   - database missing -> deploy the Worker first (provisions D1 and R2), then
//                         apply migrations
// If the existence check fails for any reason other than "not found", the
// script stops instead of deploying blindly. It never writes account or
// resource IDs and is safe to run repeatedly.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const WRANGLER_BIN = process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler';

// Wrangler 4.x follows the D1 API pagination internally (listDatabases loops
// with per_page/page until a short page) and prints the full array, not just
// the first page. See the official D1 list API (page/per_page/result_info).
export const LIST_COMMAND = ['d1', 'list', '--json'];
export const MIGRATE_COMMAND = ['d1', 'migrations', 'apply', 'DB', '--remote'];
export const DEPLOY_COMMAND = ['deploy'];

/** Reads `database_name` from wrangler.jsonc (a name, never an ID). */
export function readDatabaseName(configPath = join(REPO_ROOT, 'wrangler.jsonc')) {
  let text;
  try {
    text = readFileSync(configPath, 'utf8');
  } catch {
    throw new Error(`Could not read ${configPath} to find the D1 database name.`);
  }
  const match = text.match(/"database_name"\s*:\s*"([^"]+)"/);
  if (!match) {
    throw new Error(`Could not find "database_name" in ${configPath}.`);
  }
  return match[1];
}

function defaultRunner(args, options = {}) {
  const result = spawnSync(WRANGLER_BIN, args, {
    stdio: options.capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
  });
  return {
    status: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: (result.stderr ?? '').trim() || (result.error ? result.error.message : ''),
  };
}

function formatDetail(stderr) {
  const detail = (stderr ?? '').trim();
  return detail ? `\n${detail}` : '';
}

export function parseDatabaseList(output) {
  let parsed;
  try {
    parsed = JSON.parse(output);
  } catch {
    throw new Error('`wrangler d1 list --json` did not return valid JSON.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('`wrangler d1 list --json` returned an unexpected shape (expected an array).');
  }
  return parsed;
}

function runRequired(run, args, label) {
  const result = run(args);
  if (result.status !== 0) {
    throw new Error(`${label} failed: \`wrangler ${args.join(' ')}\`.${formatDetail(result.stderr)}`);
  }
}

export function runDeploy({
  run = defaultRunner,
  databaseName = readDatabaseName(),
  log = console.log,
} = {}) {
  const listResult = run(LIST_COMMAND, { capture: true });
  if (listResult.status !== 0) {
    throw new Error(
      'Could not check whether the D1 database exists: `wrangler d1 list --json` failed. ' +
        'Check the Workers Builds API token permissions and network access, then redeploy.' +
        formatDetail(listResult.stderr),
    );
  }

  const databases = parseDatabaseList(listResult.stdout ?? '');
  const exists = databases.some(
    (database) => database && typeof database === 'object' && database.name === databaseName,
  );

  if (exists) {
    log(`D1 database "${databaseName}" already exists. Applying migrations, then deploying.`);
    runRequired(run, MIGRATE_COMMAND, 'D1 migrations');
    runRequired(run, DEPLOY_COMMAND, 'Worker deploy');
  } else {
    log(
      `D1 database "${databaseName}" was not found. Deploying first to provision D1 and R2, then applying migrations.`,
    );
    runRequired(run, DEPLOY_COMMAND, 'First deploy (provisioning D1 and R2)');
    runRequired(run, MIGRATE_COMMAND, 'D1 migrations');
  }

  log('Deploy finished successfully.');
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    runDeploy();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Deploy stopped: ${message}`);
    process.exitCode = 1;
  }
}
