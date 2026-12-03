import type { SiteConfig } from './config';

export interface GoogleAccountConfig {
  clientId: string;
  clientSecret: string;
}

export interface EmailAccountConfig {
  apiKey: string;
  from: string;
}

export function isAccountsEnabled(config: SiteConfig): boolean {
  return config.accounts.enabled;
}

export function readGoogleAccountConfig(
  env: Pick<Env, 'GOOGLE_CLIENT_SECRET'>,
  config: SiteConfig,
): GoogleAccountConfig | null {
  if (!config.accounts.enabled) return null;
  const clientId = config.accounts.google_client_id.trim();
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? '';
  if (!clientId || !clientSecret) return null;
  return { clientId, clientSecret };
}

export function readEmailAccountConfig(
  env: Pick<Env, 'RESEND_API_KEY'>,
  config: SiteConfig,
): EmailAccountConfig | null {
  if (!config.accounts.enabled || !config.accounts.magic_link_enabled) return null;
  const apiKey = env.RESEND_API_KEY?.trim() ?? '';
  const from = config.accounts.email_from.trim();
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

export function googleRedirectUri(origin: string): string {
  return `${origin}/api/account/google/callback`;
}

/** Only local paths are accepted as the post-login destination. */
export function safeNextPath(value: string | null | undefined): string {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return '/account';
  if (value.includes('\\') || value.includes('://')) return '/account';
  if (/[\u0000-\u001f\u007f]/.test(value)) return '/account';
  return value.slice(0, 300);
}
