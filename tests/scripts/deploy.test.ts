import { describe, expect, it } from 'vitest';
import {
  DEPLOY_COMMAND,
  LIST_COMMAND,
  MIGRATE_COMMAND,
  parseArgs,
  parseDatabaseList,
  readDatabaseName,
  resolveWranglerBinary,
  runDeploy,
  withConfig,
} from '../../scripts/deploy.mjs';

interface StubResponse {
  status: number;
  stdout?: string;
  stderr?: string;
}

function stubRun(responses: StubResponse[]) {
  const calls: Array<{ args: string[]; capture: boolean }> = [];
  const queue = [...responses];
  const run = (args: string[], options?: { capture?: boolean }) => {
    calls.push({ args, capture: Boolean(options?.capture) });
    const next = queue.shift();
    if (!next) throw new Error(`Unexpected command: ${args.join(' ')}`);
    return next;
  };
  return { run, calls };
}

const LIST_WITH_DB = JSON.stringify([{ uuid: 'not-used', name: 'bdcommerce-db' }]);
const LIST_WITHOUT_DB = JSON.stringify([{ uuid: 'not-used', name: 'another-db' }]);

describe('scripts/deploy.mjs arguments', () => {
  it('parses --config with a space or equals sign', () => {
    expect(parseArgs(['--config', 'wrangler.ci.jsonc'])).toEqual({
      configPath: 'wrangler.ci.jsonc',
    });
    expect(parseArgs(['--config=wrangler.ci.jsonc'])).toEqual({
      configPath: 'wrangler.ci.jsonc',
    });
    expect(parseArgs([])).toEqual({ configPath: undefined });
  });

  it('rejects a missing config path and unknown arguments', () => {
    expect(() => parseArgs(['--config'])).toThrow(/requires a file path/);
    expect(() => parseArgs(['--config', '--json'])).toThrow(/requires a file path/);
    expect(() => parseArgs(['--config='])).toThrow(/requires a file path/);
    expect(() => parseArgs(['--dry-run'])).toThrow(/Unknown argument/);
  });

  it('appends --config to every Wrangler command', () => {
    const { run, calls } = stubRun([
      { status: 0, stdout: JSON.stringify([{ name: 'bdcommerce-ci-test-db' }]) },
      { status: 0 },
      { status: 0 },
    ]);

    runDeploy({
      run,
      configPath: 'wrangler.ci.jsonc',
      databaseName: 'bdcommerce-ci-test-db',
      log: () => {},
    });

    expect(calls.map((call) => call.args)).toEqual([
      [...LIST_COMMAND, '--config', 'wrangler.ci.jsonc'],
      [...MIGRATE_COMMAND, '--config', 'wrangler.ci.jsonc'],
      [...DEPLOY_COMMAND, '--config', 'wrangler.ci.jsonc'],
    ]);
    expect(withConfig(LIST_COMMAND, undefined)).toEqual(LIST_COMMAND);
  });

  it('reads database_name from the selected config', () => {
    expect(readDatabaseName('wrangler.jsonc')).toBe('bdcommerce-db');
  });

  it('uses the project-local Wrangler binary when it exists', () => {
    expect(
      resolveWranglerBinary({ localWrangler: '/repo/node_modules/.bin/wrangler', exists: () => true }),
    ).toBe('/repo/node_modules/.bin/wrangler');
    expect(
      resolveWranglerBinary({ localWrangler: '/repo/node_modules/.bin/wrangler', exists: () => false }),
    ).toBe('wrangler');
  });
});

describe('scripts/deploy.mjs', () => {
  it('applies migrations before deploy when the database exists', () => {
    const { run, calls } = stubRun([
      { status: 0, stdout: LIST_WITH_DB },
      { status: 0 },
      { status: 0 },
    ]);

    runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} });

    expect(calls.map((call) => call.args)).toEqual([LIST_COMMAND, MIGRATE_COMMAND, DEPLOY_COMMAND]);
    expect(calls[0]?.capture).toBe(true);
  });

  it('deploys first when the database is missing', () => {
    const { run, calls } = stubRun([
      { status: 0, stdout: LIST_WITHOUT_DB },
      { status: 0 },
      { status: 0 },
    ]);

    runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} });

    expect(calls.map((call) => call.args)).toEqual([LIST_COMMAND, DEPLOY_COMMAND, MIGRATE_COMMAND]);
  });

  it('stops without deploying when the existence check fails', () => {
    const { run, calls } = stubRun([{ status: 1, stderr: 'Authentication error' }]);

    expect(() => runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} })).toThrow(
      /Could not check whether the D1 database exists/,
    );
    expect(calls).toHaveLength(1);
  });

  it('stops when the existence check returns invalid JSON', () => {
    const { run, calls } = stubRun([{ status: 0, stdout: 'not json' }]);

    expect(() => runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} })).toThrow(
      /did not return valid JSON/,
    );
    expect(calls).toHaveLength(1);
  });

  it('stops before deploying when a migration fails', () => {
    const { run, calls } = stubRun([
      { status: 0, stdout: LIST_WITH_DB },
      { status: 1, stderr: 'migration boom' },
    ]);

    expect(() => runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} })).toThrow(
      /D1 migrations failed/,
    );
    expect(calls.map((call) => call.args)).toEqual([LIST_COMMAND, MIGRATE_COMMAND]);
  });

  it('stops before migrating when the first deploy fails', () => {
    const { run, calls } = stubRun([
      { status: 0, stdout: LIST_WITHOUT_DB },
      { status: 1, stderr: 'deploy boom' },
    ]);

    expect(() => runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} })).toThrow(
      /First deploy \(provisioning D1 and R2\) failed/,
    );
    expect(calls.map((call) => call.args)).toEqual([LIST_COMMAND, DEPLOY_COMMAND]);
  });

  it('is safe to rerun after the first deploy', () => {
    const { run, calls } = stubRun([
      // First run: missing -> deploy, then migrate.
      { status: 0, stdout: LIST_WITHOUT_DB },
      { status: 0 },
      { status: 0 },
      // Second run: the database now exists -> migrate, then deploy.
      { status: 0, stdout: LIST_WITH_DB },
      { status: 0 },
      { status: 0 },
    ]);

    runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} });
    runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} });

    expect(calls.map((call) => call.args)).toEqual([
      LIST_COMMAND,
      DEPLOY_COMMAND,
      MIGRATE_COMMAND,
      LIST_COMMAND,
      MIGRATE_COMMAND,
      DEPLOY_COMMAND,
    ]);
  });

  it('finds the database when it is late in a long list', () => {
    const many = Array.from({ length: 30 }, (_, index) => ({
      uuid: `uuid-${index}`,
      name: `db-${index}`,
    }));
    many[27] = { uuid: 'target', name: 'bdcommerce-db' };

    const { run, calls } = stubRun([
      { status: 0, stdout: JSON.stringify(many) },
      { status: 0 },
      { status: 0 },
    ]);

    runDeploy({ run, databaseName: 'bdcommerce-db', log: () => {} });

    expect(calls.map((call) => call.args)).toEqual([LIST_COMMAND, MIGRATE_COMMAND, DEPLOY_COMMAND]);
  });

  it('rejects a non-array database list', () => {
    expect(() => parseDatabaseList('{}')).toThrow(/unexpected shape/);
  });
});