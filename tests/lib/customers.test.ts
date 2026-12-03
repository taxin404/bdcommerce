import { describe, expect, it } from 'vitest';
import {
  addAddress,
  claimOrder,
  deleteAddress,
  findOrCreateEmailCustomer,
  getDefaultAddress,
  listAddresses,
  listCustomerOrders,
  upsertGoogleCustomer,
} from '../../src/lib/customers';
import { createTestDb } from '../helpers/d1-sqlite';
import { insertOrder } from '../helpers/order-fixtures';

describe('customer service', () => {
  it('links an order only with the order number and matching phone', async () => {
    const db = createTestDb();
    const customer = await findOrCreateEmailCustomer({ db: db.db, email: 'a@example.com' });
    expect(customer).not.toBeNull();
    const orderId = insertOrder(db.sqlite, {
      number: 'BDCUST1',
      phone: '01712345678',
      total: 1060,
    });

    expect(
      await claimOrder({
        db: db.db,
        customerId: customer!.id,
        number: 'BDCUST1',
        phone: '01812345678',
      }),
    ).toEqual({ ok: false, code: 'phone_mismatch' });
    expect(
      await claimOrder({
        db: db.db,
        customerId: customer!.id,
        number: 'BDCUST1',
        phone: '01712345678',
      }),
    ).toEqual({ ok: true, state: 'claimed' });
    expect(
      (
        db.sqlite.prepare('SELECT customer_id FROM orders WHERE id = ?').get(orderId) as {
          customer_id: number;
        }
      ).customer_id,
    ).toBe(customer!.id);
    expect(await listCustomerOrders(db.db, customer!.id)).toHaveLength(1);
    db.close();
  });

  it('does not let another customer claim the same order', async () => {
    const db = createTestDb();
    const first = await findOrCreateEmailCustomer({ db: db.db, email: 'a@example.com' });
    const second = await findOrCreateEmailCustomer({ db: db.db, email: 'b@example.com' });
    insertOrder(db.sqlite, { number: 'BDCUST2', phone: '01712345678' });
    await claimOrder({
      db: db.db,
      customerId: first!.id,
      number: 'BDCUST2',
      phone: '01712345678',
    });
    expect(
      await claimOrder({
        db: db.db,
        customerId: second!.id,
        number: 'BDCUST2',
        phone: '01712345678',
      }),
    ).toEqual({ ok: false, code: 'other_customer' });
    db.close();
  });

  it('links Google to an existing email customer and stores addresses', async () => {
    const db = createTestDb();
    const email = await findOrCreateEmailCustomer({ db: db.db, email: 'a@example.com' });
    const google = await upsertGoogleCustomer({
      db: db.db,
      email: 'a@example.com',
      name: 'A',
      googleSub: 'google-sub-1',
    });
    expect(google?.id).toBe(email?.id);
    expect(google?.google_sub).toBe('google-sub-1');

    const address = await addAddress({
      db: db.db,
      customerId: email!.id,
      address: {
        name: 'Alice',
        phone: '01712345678',
        division: 'Dhaka',
        district: 'Dhaka',
        upazila: 'Savar',
        address: 'House 1, Savar',
        isDefault: true,
      },
    });
    expect(address?.is_default).toBe(1);
    expect(await getDefaultAddress(db.db, email!.id)).toMatchObject({ id: address!.id });
    expect(await listAddresses(db.db, email!.id)).toHaveLength(1);
    expect(await deleteAddress({ db: db.db, customerId: email!.id, id: address!.id })).toBe(
      true,
    );
    expect(await listAddresses(db.db, email!.id)).toHaveLength(0);
    db.close();
  });
});
