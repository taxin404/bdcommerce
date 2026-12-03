import type { SiteConfig } from './config';

/**
 * UddoktaPay checkout-v2 client.
 *
 * Official API:
 *   {panel}/api/checkout-v2      -> { status, message, payment_url }
 *   {panel}/api/verify-payment   -> payment object with status COMPLETED/PENDING/ERROR
 * Header: RT-UDDOKTAPAY-API-KEY
 *
 * The panel URL is stored in settings; the API key is a Worker secret. Both
 * must be present before the checkout option is shown.
 */

export interface UddoktaPayConfig {
  apiKey: string;
  baseUrl: string;
}

export type GatewayErrorCode =
  | 'not_configured'
  | 'timeout'
  | 'auth'
  | 'rejected'
  | 'rate_limited'
  | 'unavailable'
  | 'invalid_response';

export interface UddoktaPayCharge {
  paymentUrl: string;
  invoiceId: string | null;
}

export interface UddoktaPayPayment {
  status: string;
  invoiceId: string;
  amount: string;
  orderNumber: string | null;
  transactionId: string | null;
  senderNumber: string | null;
  paymentMethod: string | null;
}

export type GatewayResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: GatewayErrorCode; status?: number };

const TIMEOUT_MS = 8_000;

export function readUddoktaPayConfig(
  env: Pick<Env, 'UDDOKTAPAY_API_KEY'>,
  config: SiteConfig,
): UddoktaPayConfig | null {
  const apiKey = env.UDDOKTAPAY_API_KEY?.trim() ?? '';
  const settings = config.payments.uddoktapay;
  const baseUrl = settings.api_url.trim().replace(/\/+$/, '');
  if (!settings.enabled || !apiKey || !baseUrl) return null;

  try {
    const parsed = new URL(baseUrl);
    if (parsed.protocol !== 'https:') return null;
    if (parsed.username || parsed.password) return null;
  } catch {
    return null;
  }

  return { apiKey, baseUrl };
}

export function isUddoktaPayConfigured(
  env: Pick<Env, 'UDDOKTAPAY_API_KEY'>,
  config: SiteConfig,
): boolean {
  return readUddoktaPayConfig(env, config) !== null;
}

function endpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/+$/, '')}${path}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function postJson(
  gateway: UddoktaPayConfig,
  path: string,
  body: unknown,
): Promise<GatewayResult<unknown>> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(endpoint(gateway.baseUrl, path), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'RT-UDDOKTAPAY-API-KEY': gateway.apiKey,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
  } catch (error) {
    const aborted =
      error instanceof Error &&
      (error.name === 'AbortError' || /abort/i.test(error.message));
    return { ok: false, code: aborted ? 'timeout' : 'unavailable' };
  } finally {
    clearTimeout(timer);
  }

  if (response.status === 401 || response.status === 403) {
    return { ok: false, code: 'auth', status: response.status };
  }
  if (response.status === 429) {
    return { ok: false, code: 'rate_limited', status: response.status };
  }
  if (response.status >= 500) {
    return { ok: false, code: 'unavailable', status: response.status };
  }
  if (!response.ok) {
    return { ok: false, code: 'rejected', status: response.status };
  }

  try {
    return { ok: true, data: (await response.json()) as unknown };
  } catch {
    return { ok: false, code: 'invalid_response', status: response.status };
  }
}

export async function createUddoktaPayCharge(input: {
  gateway: UddoktaPayConfig;
  amount: number;
  fullName: string;
  email: string | null;
  orderNumber: string;
  redirectUrl: string;
  cancelUrl: string;
  webhookUrl: string;
}): Promise<GatewayResult<UddoktaPayCharge>> {
  const result = await postJson(input.gateway, '/api/checkout-v2', {
    full_name: input.fullName,
    email: input.email || 'guest@bdcommerce.invalid',
    amount: input.amount.toFixed(2),
    metadata: { order_number: input.orderNumber },
    redirect_url: input.redirectUrl,
    return_type: 'POST',
    cancel_url: input.cancelUrl,
    webhook_url: input.webhookUrl,
  });

  if (!result.ok) return result;

  const data = asRecord(result.data);
  const paymentUrl = optionalString(data?.payment_url);
  if (data?.status !== true || !paymentUrl) {
    return { ok: false, code: 'rejected' };
  }
  try {
    if (new URL(paymentUrl).protocol !== 'https:') {
      return { ok: false, code: 'invalid_response' };
    }
  } catch {
    return { ok: false, code: 'invalid_response' };
  }

  return {
    ok: true,
    data: {
      paymentUrl,
      invoiceId: optionalString(data.invoice_id),
    },
  };
}

export async function verifyUddoktaPayPayment(input: {
  gateway: UddoktaPayConfig;
  invoiceId: string;
}): Promise<GatewayResult<UddoktaPayPayment>> {
  const result = await postJson(input.gateway, '/api/verify-payment', {
    invoice_id: input.invoiceId,
  });
  if (!result.ok) return result;

  const data = asRecord(result.data);
  const invoiceId = optionalString(data?.invoice_id);
  const status = optionalString(data?.status);
  const amount = optionalString(data?.amount);
  if (!invoiceId || !status || !amount) {
    return { ok: false, code: 'invalid_response' };
  }

  let metadata = asRecord(data?.metadata);
  if (!metadata && typeof data?.metadata === 'string') {
    try {
      metadata = asRecord(JSON.parse(data.metadata) as unknown);
    } catch {
      metadata = null;
    }
  }
  return {
    ok: true,
    data: {
      status: status.toUpperCase(),
      invoiceId,
      amount,
      orderNumber: optionalString(metadata?.order_number),
      transactionId: optionalString(data?.transaction_id),
      senderNumber: optionalString(data?.sender_number),
      paymentMethod: optionalString(data?.payment_method),
    },
  };
}
