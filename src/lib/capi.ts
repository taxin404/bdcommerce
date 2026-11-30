const encoder = new TextEncoder();

export const CAPI_TIMEOUT_MS = 5_000;
export const CAPI_GRAPH_VERSION = 'v27.0';

export interface CapiUser {
  email?: string | null;
  /** Normalized Bangladeshi number, e.g. 01712345678. */
  phone?: string | null;
  name?: string | null;
  district?: string | null;
  country?: string | null;
  clientIp?: string | null;
  clientUserAgent?: string | null;
  fbp?: string | null;
  fbc?: string | null;
}

export interface CapiLine {
  id: string;
  quantity: number;
  item_price: number;
}

export interface CapiPurchaseInput {
  pixelId: string;
  accessToken: string;
  eventId: string;
  /** Unix seconds. */
  eventTime: number;
  sourceUrl: string;
  value: number;
  currency: string;
  orderNumber: string;
  lines: CapiLine[];
  user: CapiUser;
  testEventCode?: string | null;
}

export interface CapiPayload {
  data: Array<Record<string, unknown>>;
  test_event_code?: string;
}

export async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(value));
  return [...new Uint8Array(digest)]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('');
}

/** Meta wants the country code and no leading zero: 8801XXXXXXXXX. */
export function normalizeCapiPhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('880')) return digits;
  if (digits.startsWith('0')) return `88${digits}`;
  return `880${digits}`;
}

function normalizeNamePart(value: string): string {
  return value.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim();
}

function splitName(name: string | null | undefined): { first: string; last: string } {
  const parts = normalizeNamePart(name ?? '').split(/\s+/).filter(Boolean);
  return { first: parts[0] ?? '', last: parts.length > 1 ? parts[parts.length - 1]! : '' };
}

function normalizeCity(value: string | null | undefined): string {
  return normalizeNamePart(value ?? '').replace(/\s+/g, '');
}

/**
 * Builds the Meta Conversions API Purchase payload. Personal fields are
 * normalized and SHA-256 hashed; `fbp`/`fbc` and the IP/user-agent are Meta's
 * own matching identifiers and stay unhashed. Nothing here is logged.
 */
export async function buildCapiPurchasePayload(
  input: CapiPurchaseInput,
): Promise<CapiPayload> {
  const userData: Record<string, unknown> = {};

  const email = input.user.email?.trim().toLowerCase();
  if (email) userData.em = [await sha256Hex(email)];

  const phone = input.user.phone?.trim();
  if (phone) userData.ph = [await sha256Hex(normalizeCapiPhone(phone))];

  const { first, last } = splitName(input.user.name);
  if (first) userData.fn = [await sha256Hex(first)];
  if (last) userData.ln = [await sha256Hex(last)];

  const city = normalizeCity(input.user.district);
  if (city) userData.ct = [await sha256Hex(city)];

  const country = (input.user.country ?? 'bd').trim().toLowerCase() || 'bd';
  userData.country = [await sha256Hex(country)];

  if (input.user.clientIp) userData.client_ip_address = input.user.clientIp;
  if (input.user.clientUserAgent) userData.client_user_agent = input.user.clientUserAgent;
  if (input.user.fbp) userData.fbp = input.user.fbp;
  if (input.user.fbc) userData.fbc = input.user.fbc;

  const numItems = input.lines.reduce((total, line) => total + line.quantity, 0);

  const payload: CapiPayload = {
    data: [
      {
        event_name: 'Purchase',
        event_time: input.eventTime,
        event_id: input.eventId,
        event_source_url: input.sourceUrl,
        action_source: 'website',
        user_data: userData,
        custom_data: {
          currency: input.currency,
          value: input.value,
          order_id: input.orderNumber,
          content_type: 'product',
          content_ids: input.lines.map((line) => line.id),
          contents: input.lines.map((line) => ({
            id: line.id,
            quantity: line.quantity,
            item_price: line.item_price,
          })),
          num_items: numItems,
        },
      },
    ],
  };

  const testEventCode = input.testEventCode?.trim();
  if (testEventCode) payload.test_event_code = testEventCode;
  return payload;
}

/**
 * Sends one Purchase event. Fail-soft: a timeout, network error, or Meta
 * outage resolves to false and never reaches the checkout response.
 */
export async function sendCapiPurchase(
  input: CapiPurchaseInput,
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CAPI_TIMEOUT_MS);

  try {
    const payload = await buildCapiPurchasePayload(input);
    // The official request shape keeps `access_token` out of the URL (and so
    // out of URL logs) by sending it as a multipart form field.
    const form = new FormData();
    form.set('access_token', input.accessToken);
    form.set('data', JSON.stringify(payload.data));
    if (payload.test_event_code) form.set('test_event_code', payload.test_event_code);

    const response = await fetchImpl(
      `https://graph.facebook.com/${CAPI_GRAPH_VERSION}/${encodeURIComponent(input.pixelId)}/events`,
      {
        method: 'POST',
        body: form,
        signal: controller.signal,
      },
    );
    return response.ok;
  } catch (error) {
    // Never log personal data; the error kind is enough for the owner.
    console.warn(
      '[capi] Purchase event failed:',
      error instanceof Error ? error.name : 'unknown',
    );
    return false;
  } finally {
    clearTimeout(timer);
  }
}