import { describe, expect, it, vi } from 'vitest';
import {
  buildCapiPurchasePayload,
  normalizeCapiPhone,
  sendCapiPurchase,
  sha256Hex,
  type CapiPurchaseInput,
} from '../../src/lib/capi';

function purchase(overrides: Partial<CapiPurchaseInput> = {}): CapiPurchaseInput {
  return {
    pixelId: '1234567890',
    accessToken: 'token',
    eventId: 'purchase:BDABC123',
    eventTime: 1_762_900_000,
    sourceUrl: 'https://shop.example/',
    value: 1260,
    currency: 'BDT',
    orderNumber: 'BDABC123',
    lines: [{ id: 'cotton-panjabi', quantity: 1, item_price: 1200 }],
    user: {
      email: 'Buyer@Example.com ',
      phone: '01712345678',
      name: 'Hasina Rahman',
      district: 'Dhaka',
      country: 'bd',
      clientIp: '203.0.113.9',
      clientUserAgent: 'test-agent',
      fbp: 'fb.1.1558571054389.1098115397',
      fbc: 'fb.1.1554763741205.AbCdEfGh',
    },
    ...overrides,
  };
}

describe('CAPI helpers', () => {
  it('hashes with SHA-256 hex', async () => {
    expect(await sha256Hex('test')).toBe(
      '9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08',
    );
  });

  it('formats phone numbers as 880 without the leading zero', () => {
    expect(normalizeCapiPhone('01712345678')).toBe('8801712345678');
    expect(normalizeCapiPhone('+8801712345678')).toBe('8801712345678');
    expect(normalizeCapiPhone('880 1712-345-678')).toBe('8801712345678');
  });

  it('hashes personal fields and never includes the raw values', async () => {
    const payload = await buildCapiPurchasePayload(purchase());
    const event = payload.data[0] as { user_data: Record<string, unknown>; event_id: string };

    expect(event.event_id).toBe('purchase:BDABC123');
    expect(event.user_data.em).toEqual([await sha256Hex('buyer@example.com')]);
    expect(event.user_data.ph).toEqual([await sha256Hex('8801712345678')]);
    expect(event.user_data.fn).toEqual([await sha256Hex('hasina')]);
    expect(event.user_data.ln).toEqual([await sha256Hex('rahman')]);
    expect(event.user_data.ct).toEqual([await sha256Hex('dhaka')]);
    expect(event.user_data.country).toEqual([await sha256Hex('bd')]);
    expect(event.user_data.fbp).toBe('fb.1.1558571054389.1098115397');
    expect(event.user_data.client_ip_address).toBe('203.0.113.9');

    const serialized = JSON.stringify(payload);
    expect(serialized).not.toContain('01712345678');
    expect(serialized).not.toContain('Buyer@Example.com');
    expect(serialized).not.toContain('Hasina');
  });

  it('carries action_source, custom_data, currency, and the order id', async () => {
    const payload = await buildCapiPurchasePayload(purchase());
    const event = payload.data[0] as Record<string, unknown>;
    expect(event.event_name).toBe('Purchase');
    expect(event.action_source).toBe('website');
    expect(event.event_source_url).toBe('https://shop.example/');
    expect(event.custom_data).toEqual({
      currency: 'BDT',
      value: 1260,
      order_id: 'BDABC123',
      content_type: 'product',
      content_ids: ['cotton-panjabi'],
      contents: [{ id: 'cotton-panjabi', quantity: 1, item_price: 1200 }],
      num_items: 1,
    });
  });

  it('adds test_event_code only when provided', async () => {
    expect((await buildCapiPurchasePayload(purchase())).test_event_code).toBeUndefined();
    expect(
      (await buildCapiPurchasePayload(purchase({ testEventCode: 'TEST123' }))).test_event_code,
    ).toBe('TEST123');
  });

  it('is fail-soft when Meta is unreachable', async () => {
    const failing = vi.fn(async () => {
      throw new Error('network down');
    }) as unknown as typeof fetch;
    await expect(sendCapiPurchase(purchase(), failing)).resolves.toBe(false);

    const ok = vi.fn(async () => new Response('{}', { status: 200 })) as unknown as typeof fetch;
    await expect(sendCapiPurchase(purchase(), ok)).resolves.toBe(true);
  });
});