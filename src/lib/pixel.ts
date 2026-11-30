import type { SiteConfig } from './config';

export function isValidPixelId(value: string): boolean {
  return /^\d{5,20}$/.test(value.trim());
}

/** The Pixel loads only when a valid Meta Pixel ID is configured. */
export function pixelIdFromConfig(config: Pick<SiteConfig, 'tracking'>): string {
  const value = config.tracking.fbPixelId.trim();
  return isValidPixelId(value) ? value : '';
}