import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { app } from '../../src/api/app';
import { sha256Hex } from '../../src/lib/capi';
import { checkoutBody, jsonRequest } from '../helpers/checkout-fixtures';
import {
  createTestDb,
  insertProduct,
  insertSetting,
  type TestEnvironment,
} from '../helpers/d1-sqlite';

let environment: TestEnvironment | null = null;
let fetchSpy: ReturnType<typeof vi.fn>;

function env(extra: Record<string, unknown> = {}): Env {
  if (!environment) throw new Error('test database is not ready');
  return {
    DB: environment.adapter,
    ADMIN_PASSPHRASE: 'test-passphrase-with-enough-length',
    ...extra,
  } as unknown as Env;
}

function executionContext(tasks: Array<Promise<unknown>>): ExecutionContext {
  return {
    waitUntil: (promise: Promise<unknown>) => tasks.push(promise),
    passThroughOnException: () => {},
  } as unknown as ExecutionContext;
}

function setupTracking(pixelId = '1234567890'): void {
  if (!environment) throw new Error('test database is not ready');
  insertSetting(environment.sqlite, 'tracking', { fbPixelId: pixelId, capi: true });
}

beforeEach(() => {
  environment = createTestDb();
  insertProduct(environment.sqlite, { id: 1, slug: 'panjabi', price: 1200 });
  fetchSpy = vi.fn(async () => new Response('{}', { status: 200 }));
  vi.stubGlobal('fetch', fetchSpy);
});

afterEach(() => {
  vi.unstubAllGlobals();
  environment?.close();
  environment = null;
});

describe('Meta Conversions API from checkout', () => {
  it('sends exactly one Purchase event for a new order', async () => {
    setupTracking();
    const tasks: Array<Promise<unknown>> = [];
    const response = await app.request(
      '/api/checkout',
      jsonRequest(checkoutBody([{ product_id: 1, qty: 1 }])),
      env({ FB_CAPI_ACCESS_TOKEN: 'token' }),
      executionContext(tasks),
    );

    expect(response.status).toBe(201);
    const payload = (await response.json()) as { data: { number: string } };

    const cookie = response.headers.get('set-cookie') ?? '';
    expect(cookie).toMatch(new RegExp(`ot_${payload.data.number}=`));
    expect(cookie).toContain(`Path=/order/${payload.data.number}`);
    expect(cookie).toContain('Max-Age=900');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).not.toContain('Secure');

    await Promise.allSettled(tasks);
    expect(tasks).toHaveLength(1);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const call = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(call[0]).toBe('https://graph.facebook.com/v27.0/1234567890/events');

    const form = call[1].body as FormData;
    expect(form.get('access_token')).toBe('token');
    const data = JSON.parse(String(form.get('data'))) as Array<Record<string, unknown>>;
    const event = data[0]!;
    expect(event.event_name).toBe('Purchase');
    expect(event.event_id).toBe(`purchase:${payload.data.number}`);
    expect(event.action_source).toBe('website');

    expect(call[0]).not.toContain('token');
    expect(JSON.stringify(data)).not.toContain('01712345678');
    const userData = event.user_data as { ph: string[] };
    expect(userData.ph).toEqual([await sha256Hex('8801712345678')]);
  });

  it('does not send a second event on an idempotent retry', async () => {
    setupTracking();
    const body = checkoutBody([{ product_id: 1, qty: 1 }]);
    const tasks: Array<Promise<unknown>> = [];

    const first = await app.request(
      '/api/checkout',
      jsonRequest(body),
      env({ FB_CAPI_ACCESS_TOKEN: 'token' }),
      executionContext(tasks),
    );
    const second = await app.request(
      '/api/checkout',
      jsonRequest(body),
      env({ FB_CAPI_ACCESS_TOKEN: 'token' }),
      executionContext(tasks),
    );
    await Promise.allSettled(tasks);

    expect(first.status).toBe(201);
    expect(second.status).toBe(200);
    expect(second.headers.get('set-cookie')).toContain('ot_');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('never sends Purchase for an order rejected by the fraud checks', async () => {
    setupTracking();
    environment!.sqlite
      .prepare('INSERT INTO blocklist (phone, reason, created_at) VALUES (?, ?, ?)')
      .run('01712345678', 'test', new Date().toISOString());

    const tasks: Array<Promise<unknown>> = [];
    const response = await app.request(
      '/api/checkout',
      jsonRequest(checkoutBody([{ product_id: 1, qty: 1 }])),
      env({ FB_CAPI_ACCESS_TOKEN: 'token' }),
      executionContext(tasks),
    );
    await Promise.allSettled(tasks);

    expect(response.status).toBe(403);
    expect(tasks).toHaveLength(0);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('does nothing without the optional token or the CAPI flag', async () => {
    setupTracking();
    const tasks: Array<Promise<unknown>> = [];

    const noToken = await app.request(
      '/api/checkout',
      jsonRequest(checkoutBody([{ product_id: 1, qty: 1 }])),
      env(),
      executionContext(tasks),
    );
    expect(noToken.status).toBe(201);
    await Promise.allSettled(tasks);
    expect(fetchSpy).not.toHaveBeenCalled();

    insertSetting(environment!.sqlite, 'tracking', { fbPixelId: '1234567890', capi: false });
    const disabled = await app.request(
      '/api/checkout',
      jsonRequest(checkoutBody([{ product_id: 1, qty: 1 }])),
      env({ FB_CAPI_ACCESS_TOKEN: 'token' }),
      executionContext(tasks),
    );
    expect(disabled.status).toBe(201);
    await Promise.allSettled(tasks);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});