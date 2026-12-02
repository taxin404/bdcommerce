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
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const LOCAL_WRANGLER = resolve(
  REPO_ROOT,
  'node_modules',
  '.bin',
  process.platform === 'win32' ? 'wrangler.cmd' : 'wrangler',
);

/** Uses the project-local Wrangler when installed, otherwise the PATH command. */
export function resolveWranglerBinary({ localWrangler = LOCAL_WRANGLER, exists = existsSync } = {}) {
  return exists(localWrangler) ? localWrangler : 'wrangler';
}

const WRANGLER_BIN = resolveWranglerBinary();

// Wrangler 4.x follows the D1 API pagination internally (listDatabases loops
// with per_page/page until a short page) and prints the full array, not just
// the first page. See the official D1 list API (page/per_page/result_info).
export const LIST_COMMAND = ['d1', 'list', '--json'];
export const MIGRATE_COMMAND = ['d1', 'migrations', 'apply', 'DB', '--remote'];
export const DEPLOY_COMMAND = ['deploy'];

/** Adds a Wrangler config path to a command when one was supplied. */
export function withConfig(args, configPath) {
  return configPath ? [...args, '--config', configPath] : [...args];
}

/** Parses `--config <file>` (and `--config=<file>`) from the CLI arguments. */
export function parseArgs(argv = process.argv.slice(2)) {
  let configPath;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === '--config') {
      const value = argv[index + 1];
      if (!value || value.startsWith('--')) throw new Error('--config requires a file path.');
      configPath = value;
      index += 1;
    } else if (arg.startsWith('--config=')) {
      const value = arg.slice('--config='.length);
      if (!value) throw new Error('--config requires a file path.');
      configPath = value;
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }
  return { configPath };
}

/** Reads `database_name` from a Wrangler config (a name, never an ID). */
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
  configPath,
  databaseName = readDatabaseName(configPath),
  log = console.log,
} = {}) {
  if (configPath) log(`Using Wrangler config "${configPath}".`);

  const listResult = run(withConfig(LIST_COMMAND, configPath), { capture: true });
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
    runRequired(run, withConfig(MIGRATE_COMMAND, configPath), 'D1 migrations');
    runRequired(run, withConfig(DEPLOY_COMMAND, configPath), 'Worker deploy');
  } else {
    log(
      `D1 database "${databaseName}" was not found. Deploying first to provision D1 and R2, then applying migrations.`,
    );
    runRequired(
      run,
      withConfig(DEPLOY_COMMAND, configPath),
      'First deploy (provisioning D1 and R2)',
    );
    runRequired(run, withConfig(MIGRATE_COMMAND, configPath), 'D1 migrations');
  }

  log('Deploy finished successfully.');
}

const invokedDirectly =
  process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  try {
    const { configPath } = parseArgs();
    runDeploy({ configPath });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Deploy stopped: ${message}`);
    process.exitCode = 1;
  }
}
