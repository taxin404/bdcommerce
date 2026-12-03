import { afterEach, describe, expect, it, vi } from 'vitest';
import { defaultConfig, mergeConfig } from '../../src/lib/config';
import {
  createUddoktaPayCharge,
  readUddoktaPayConfig,
  verifyUddoktaPayPayment,
} from '../../src/lib/uddoktapay';

function gatewayConfig() {
  return mergeConfig(defaultConfig, {
    payments: {
      ...defaultConfig.payments,
      uddoktapay: { enabled: true, api_url: 'https://pay.example.com' },
    },
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('UddoktaPay configuration', () => {
  it('is hidden unless enabled, keyed, and given a URL', () => {
    expect(
      readUddoktaPayConfig({}, gatewayConfig()),
    ).toBeNull();
    expect(
      readUddoktaPayConfig({ UDDOKTAPAY_API_KEY: 'key' }, defaultConfig),
    ).toBeNull();
    expect(
      readUddoktaPayConfig({ UDDOKTAPAY_API_KEY: 'key' }, gatewayConfig()),
    ).toEqual({ apiKey: 'key', baseUrl: 'https://pay.example.com' });
  });

  it('rejects a non-https panel URL at runtime', () => {
    const config = gatewayConfig();
    // The settings schema rejects this; simulate a tampered/stale runtime value.
    config.payments.uddoktapay.api_url = 'http://pay.example.com';
    expect(readUddoktaPayConfig({ UDDOKTAPAY_API_KEY: 'key' }, config)).toBeNull();
  });
});

describe('UddoktaPay checkout-v2 client', () => {
  it('sends the official headers/body and returns the payment URL', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          status: true,
          message: 'Payment Url',
          payment_url: 'https://sandbox.uddoktapay.com/payment/abc',
        }),
        { status: 200, headers: { 'content-type': 'application/json' } },
      ),
    );
    vi.stubGlobal('fetch', fetchMock);

    const result = await createUddoktaPayCharge({
      gateway: { apiKey: 'secret-key', baseUrl: 'https://pay.example.com' },
      amount: 1060,
      fullName: 'Test Customer',
      email: null,
      orderNumber: 'BDTEST123',
      redirectUrl: 'https://shop.example/api/uddoktapay/return?order=BDTEST123',
      cancelUrl: 'https://shop.example/order/BDTEST123?payment=cancelled',
      webhookUrl: 'https://shop.example/api/uddoktapay/webhook',
    });

    expect(result).toEqual({
      ok: true,
      data: {
        paymentUrl: 'https://sandbox.uddoktapay.com/payment/abc',
        invoiceId: null,
      },
    });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://pay.example.com/api/checkout-v2');
    expect(init.headers).toMatchObject({
      'RT-UDDOKTAPAY-API-KEY': 'secret-key',
      'Content-Type': 'application/json',
    });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    expect(body).toMatchObject({
      amount: '1060.00',
      metadata: { order_number: 'BDTEST123' },
      return_type: 'POST',
    });
  });

  it('rejects a non-https payment URL', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({ status: true, payment_url: 'javascript:alert(1)' }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );
    const result = await createUddoktaPayCharge({
      gateway: { apiKey: 'key', baseUrl: 'https://pay.example.com' },
      amount: 100,
      fullName: 'Test',
      email: null,
      orderNumber: 'BD1',
      redirectUrl: 'https://shop.example/return',
      cancelUrl: 'https://shop.example/cancel',
      webhookUrl: 'https://shop.example/webhook',
    });
    expect(result).toEqual({ ok: false, code: 'invalid_response' });
  });

  it('parses a completed verification response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        new Response(
          JSON.stringify({
            status: 'COMPLETED',
            invoice_id: 'INV-1',
            amount: '1060.00',
            transaction_id: 'TRX-1',
            sender_number: '01712345678',
            payment_method: 'bkash',
            metadata: { order_number: 'BDTEST123' },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } },
        ),
      ),
    );

    const result = await verifyUddoktaPayPayment({
      gateway: { apiKey: 'key', baseUrl: 'https://pay.example.com' },
      invoiceId: 'INV-1',
    });
    expect(result).toMatchObject({
      ok: true,
      data: {
        status: 'COMPLETED',
        invoiceId: 'INV-1',
        amount: '1060.00',
        orderNumber: 'BDTEST123',
        transactionId: 'TRX-1',
      },
    });
  });

  it('maps an auth failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('no', { status: 401 })),
    );
    const result = await verifyUddoktaPayPayment({
      gateway: { apiKey: 'bad', baseUrl: 'https://pay.example.com' },
      invoiceId: 'INV-1',
    });
    expect(result).toEqual({ ok: false, code: 'auth', status: 401 });
  });
});
