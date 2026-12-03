import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('Purchase event fires once per order', () => {
  const page = readFileSync('src/pages/order/[number].astro', 'utf8');

  it('guards with a per-order localStorage key', () => {
    expect(page).toContain("var key = 'fb_purchase_' + orderNumber;");
    expect(page).toContain("window.localStorage.setItem(key, '1')");
  });

  it('renders only for the just-placed signed-cookie view', () => {
    expect(page).toContain('const justPlaced = Boolean(');
    expect(page).toContain('tokenValid &&');
    expect(page).toContain("result.order.payment_method !== 'uddoktapay'");
    expect(page).toContain("result.order.payment_status === 'paid'");
    expect(page).toContain('pixelId && justPlaced && order');
  });

  it('shares the event id with the server Conversions API event', () => {
    expect(page).toContain("eventID: 'purchase:' + orderNumber");
    const checkout = readFileSync('src/api/routes/checkout.ts', 'utf8');
    expect(checkout).toContain('eventId: `purchase:${result.order.number}`');
  });
});