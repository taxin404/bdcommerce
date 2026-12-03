import { normalizePhone } from './phone';

export interface CustomerRow {
  id: number;
  email: string;
  name: string | null;
  google_sub: string | null;
  created_at: string;
  updated_at: string;
}

export interface CustomerOrderRow {
  number: string;
  status: string;
  total: number;
  payment_status: string;
  created_at: string;
}

export interface SavedAddressRow {
  id: number;
  customer_id: number;
  label: string | null;
  name: string;
  phone: string;
  division: string | null;
  district: string | null;
  upazila: string | null;
  address: string;
  is_default: number;
  created_at: string;
  updated_at: string;
}

export function normalizeEmail(value: string): string | null {
  const email = value.trim().toLowerCase();
  if (!email || email.length > 200) return null;
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

async function selectByEmail(db: D1Database, email: string): Promise<CustomerRow | null> {
  return db
    .prepare(
      'SELECT id, email, name, google_sub, created_at, updated_at FROM customers WHERE email = ? LIMIT 1',
    )
    .bind(email)
    .first<CustomerRow>();
}

async function selectById(db: D1Database, id: number): Promise<CustomerRow | null> {
  return db
    .prepare(
      'SELECT id, email, name, google_sub, created_at, updated_at FROM customers WHERE id = ? LIMIT 1',
    )
    .bind(id)
    .first<CustomerRow>();
}

function isUniqueError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /UNIQUE|constraint/i.test(message);
}

export async function upsertGoogleCustomer(input: {
  db: D1Database;
  email: string;
  name: string | null;
  googleSub: string;
  now?: string;
}): Promise<CustomerRow | null> {
  const now = input.now ?? new Date().toISOString();
  const bySub = await input.db
    .prepare('SELECT id, email, name, google_sub, created_at, updated_at FROM customers WHERE google_sub = ? LIMIT 1')
    .bind(input.googleSub)
    .first<CustomerRow>();
  if (bySub) {
    await input.db
      .prepare('UPDATE customers SET name = ?, updated_at = ? WHERE id = ?')
      .bind(input.name, now, bySub.id)
      .run();
    return selectById(input.db, bySub.id);
  }

  const byEmail = await selectByEmail(input.db, input.email);
  if (byEmail) {
    if (byEmail.google_sub && byEmail.google_sub !== input.googleSub) return null;
    await input.db
      .prepare('UPDATE customers SET google_sub = ?, name = ?, updated_at = ? WHERE id = ?')
      .bind(input.googleSub, input.name, now, byEmail.id)
      .run();
    return selectById(input.db, byEmail.id);
  }

  try {
    const result = await input.db
      .prepare(
        'INSERT INTO customers (email, name, google_sub, created_at, updated_at) VALUES (?, ?, ?, ?, ?)',
      )
      .bind(input.email, input.name, input.googleSub, now, now)
      .run();
    return selectById(input.db, Number(result.meta.last_row_id));
  } catch (error) {
    if (!isUniqueError(error)) throw error;
    const raced = await selectByEmail(input.db, input.email);
    if (!raced) return null;
    if (raced.google_sub && raced.google_sub !== input.googleSub) return null;
    return raced;
  }
}

export async function findOrCreateEmailCustomer(input: {
  db: D1Database;
  email: string;
  now?: string;
}): Promise<CustomerRow | null> {
  const now = input.now ?? new Date().toISOString();
  const existing = await selectByEmail(input.db, input.email);
  if (existing) return existing;
  try {
    const result = await input.db
      .prepare(
        'INSERT INTO customers (email, name, google_sub, created_at, updated_at) VALUES (?, NULL, NULL, ?, ?)',
      )
      .bind(input.email, now, now)
      .run();
    return selectById(input.db, Number(result.meta.last_row_id));
  } catch (error) {
    if (!isUniqueError(error)) throw error;
    return selectByEmail(input.db, input.email);
  }
}

export async function getCustomerById(db: D1Database, id: number): Promise<CustomerRow | null> {
  return selectById(db, id);
}

export async function listCustomerOrders(
  db: D1Database,
  customerId: number,
  limit = 20,
): Promise<CustomerOrderRow[]> {
  const { results } = await db
    .prepare(
      `SELECT number, status, total, payment_status, created_at
         FROM orders
        WHERE customer_id = ?
        ORDER BY created_at DESC, id DESC
        LIMIT ?`,
    )
    .bind(customerId, Math.min(Math.max(limit, 1), 50))
    .all<CustomerOrderRow>();
  return results;
}

export type ClaimResult =
  | { ok: true; state: 'claimed' | 'already_claimed' }
  | { ok: false; code: 'not_found' | 'phone_mismatch' | 'other_customer' };

/** Linking past orders always requires both the order number and phone. */
export async function claimOrder(input: {
  db: D1Database;
  customerId: number;
  number: string;
  phone: string;
  now?: string;
}): Promise<ClaimResult> {
  const number = input.number.trim().toUpperCase();
  const phone = normalizePhone(input.phone);
  if (!phone) return { ok: false, code: 'phone_mismatch' };
  const now = input.now ?? new Date().toISOString();

  const order = await input.db
    .prepare('SELECT id, phone, customer_id FROM orders WHERE number = ? LIMIT 1')
    .bind(number)
    .first<{ id: number; phone: string; customer_id: number | null }>();
  if (!order) return { ok: false, code: 'not_found' };
  if (order.phone !== phone) return { ok: false, code: 'phone_mismatch' };
  if (order.customer_id === input.customerId) return { ok: true, state: 'already_claimed' };
  if (order.customer_id !== null) return { ok: false, code: 'other_customer' };

  const result = await input.db
    .prepare(
      `UPDATE orders SET customer_id = ?, updated_at = ?
        WHERE id = ? AND customer_id IS NULL AND phone = ?`,
    )
    .bind(input.customerId, now, order.id, phone)
    .run();
  if (result.meta.changes) return { ok: true, state: 'claimed' };
  const current = await input.db
    .prepare('SELECT customer_id FROM orders WHERE id = ? LIMIT 1')
    .bind(order.id)
    .first<{ customer_id: number | null }>();
  return current?.customer_id === input.customerId
    ? { ok: true, state: 'already_claimed' }
    : { ok: false, code: 'other_customer' };
}

export async function listAddresses(
  db: D1Database,
  customerId: number,
): Promise<SavedAddressRow[]> {
  const { results } = await db
    .prepare(
      `SELECT id, customer_id, label, name, phone, division, district, upazila,
              address, is_default, created_at, updated_at
         FROM saved_addresses WHERE customer_id = ?
         ORDER BY is_default DESC, id DESC LIMIT 20`,
    )
    .bind(customerId)
    .all<SavedAddressRow>();
  return results;
}

export async function getDefaultAddress(
  db: D1Database,
  customerId: number,
): Promise<SavedAddressRow | null> {
  return db
    .prepare(
      `SELECT id, customer_id, label, name, phone, division, district, upazila,
              address, is_default, created_at, updated_at
         FROM saved_addresses WHERE customer_id = ?
         ORDER BY is_default DESC, id DESC LIMIT 1`,
    )
    .bind(customerId)
    .first<SavedAddressRow>();
}

export type AddressInput = {
  label?: string | null;
  name: string;
  phone: string;
  division?: string | null;
  district?: string | null;
  upazila?: string | null;
  address: string;
  isDefault?: boolean;
};

export async function addAddress(input: {
  db: D1Database;
  customerId: number;
  address: AddressInput;
  now?: string;
}): Promise<SavedAddressRow | null> {
  const phone = normalizePhone(input.address.phone);
  const name = input.address.name.trim();
  const address = input.address.address.trim();
  if (!phone || name.length < 2 || name.length > 100 || address.length < 5) return null;

  const count = await input.db
    .prepare('SELECT COUNT(*) AS count FROM saved_addresses WHERE customer_id = ?')
    .bind(input.customerId)
    .first<{ count: number }>();
  if ((count?.count ?? 0) >= 10) return null;

  const now = input.now ?? new Date().toISOString();
  const statements: D1PreparedStatement[] = [];
  if (input.address.isDefault) {
    statements.push(
      input.db
        .prepare('UPDATE saved_addresses SET is_default = 0 WHERE customer_id = ?')
        .bind(input.customerId),
    );
  }
  statements.push(
    input.db
      .prepare(
        `INSERT INTO saved_addresses (
           customer_id, label, name, phone, division, district, upazila, address,
           is_default, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        input.customerId,
        input.address.label?.trim().slice(0, 40) || null,
        name,
        phone,
        input.address.division?.trim().slice(0, 80) || null,
        input.address.district?.trim().slice(0, 80) || null,
        input.address.upazila?.trim().slice(0, 80) || null,
        address.slice(0, 500),
        input.address.isDefault ? 1 : 0,
        now,
        now,
      ),
  );
  await input.db.batch(statements);
  return input.db
    .prepare(
      `SELECT id, customer_id, label, name, phone, division, district, upazila,
              address, is_default, created_at, updated_at
         FROM saved_addresses WHERE customer_id = ?
         ORDER BY id DESC LIMIT 1`,
    )
    .bind(input.customerId)
    .first<SavedAddressRow>();
}

export async function deleteAddress(input: {
  db: D1Database;
  customerId: number;
  id: number;
}): Promise<boolean> {
  const result = await input.db
    .prepare('DELETE FROM saved_addresses WHERE id = ? AND customer_id = ?')
    .bind(input.id, input.customerId)
    .run();
  return Boolean(result.meta.changes);
}
