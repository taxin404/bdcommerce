type Fbq = (...args: unknown[]) => void;

declare global {
  interface Window {
    fbq?: Fbq;
  }
}

/**
 * Fires a standard Meta Pixel event when the Pixel is loaded. When it is not
 * configured, `window.fbq` is undefined and this is a no-op, so browsing never
 * depends on a third-party script.
 */
export function trackPixel(
  event: string,
  params: Record<string, unknown> = {},
  eventId?: string,
): void {
  if (typeof window === 'undefined') return;
  const fbq = window.fbq;
  if (typeof fbq !== 'function') return;

  try {
    if (eventId) fbq('track', event, params, { eventID: eventId });
    else fbq('track', event, params);
  } catch {
    // A tracking outage must never break the cart or checkout UI.
  }
}