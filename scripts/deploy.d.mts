// Type declarations for the plain ESM deploy script (`scripts/deploy.mjs`).
export interface DeployRunResult {
  status: number;
  stdout?: string;
  stderr?: string;
}

export interface DeployRunOptions {
  capture?: boolean;
}

export type DeployRunner = (args: string[], options?: DeployRunOptions) => DeployRunResult;

export interface DeployOptions {
  run?: DeployRunner;
  configPath?: string;
  databaseName?: string;
  log?: (message: string) => void;
}

export interface ResolveWranglerOptions {
  localWrangler?: string;
  exists?: (path: string) => boolean;
}

export const LIST_COMMAND: string[];
export const MIGRATE_COMMAND: string[];
export const DEPLOY_COMMAND: string[];

export function resolveWranglerBinary(options?: ResolveWranglerOptions): string;
export function withConfig(args: string[], configPath?: string): string[];
export function parseArgs(argv?: string[]): { configPath: string | undefined };
export function readDatabaseName(configPath?: string): string;
export function parseDatabaseList(output: string): unknown[];
export function runDeploy(options?: DeployOptions): void;
