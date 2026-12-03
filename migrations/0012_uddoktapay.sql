-- Phase 8P: allow UddoktaPay as a payment method.
--
-- SQLite cannot alter a CHECK constraint in place, so the orders table is
-- rebuilt once. D1 runs a migration in one transaction and supports
-- `PRAGMA defer_foreign_keys = on`, so the child rows are backed up first and
-- restored before the transaction ends. The previous Worker keeps working
-- because every old column keeps its name/type and the new columns are
-- nullable; only the payment_method CHECK is widened.

CREATE TABLE _orders_items_backup AS SELECT * FROM order_items;
CREATE TABLE _orders_events_backup AS SELECT * FROM order_events;

CREATE TABLE orders_new (
  id integer PRIMARY KEY NOT NULL,
  number text NOT NULL,
  status text DEFAULT 'pending' NOT NULL,
  customer_name text NOT NULL,
  phone text NOT NULL,
  email text,
  division text,
  district text,
  upazila text,
  address text NOT NULL,
  note text,
  subtotal integer NOT NULL,
  discount integer DEFAULT 0 NOT NULL,
  shipping_fee integer NOT NULL,
  total integer NOT NULL,
  coupon_code text,
  payment_method text NOT NULL,
  payment_status text DEFAULT 'unpaid' NOT NULL,
  payment_trx_id text,
  payment_sender text,
  payment_invoice_id text,
  payment_url text,
  courier text,
  consignment_id text,
  tracking_code text,
  ip_hash text,
  idempotency_key text,
  created_at text NOT NULL,
  updated_at text NOT NULL,
  request_hash text,
  courier_status text,
  courier_status_updated_at text,
  courier_claim text,
  courier_claimed_at text,
  CONSTRAINT orders_status_check CHECK (status in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned')),
  CONSTRAINT orders_payment_method_check CHECK (payment_method in ('cod', 'bkash', 'nagad', 'uddoktapay')),
  CONSTRAINT orders_payment_status_check CHECK (payment_status in ('unpaid', 'pending_verification', 'paid', 'refunded'))
);

INSERT INTO orders_new (
  id, number, status, customer_name, phone, email, division, district, upazila,
  address, note, subtotal, discount, shipping_fee, total, coupon_code,
  payment_method, payment_status, payment_trx_id, payment_sender,
  payment_invoice_id, payment_url, courier, consignment_id, tracking_code,
  ip_hash, idempotency_key, created_at, updated_at, request_hash,
  courier_status, courier_status_updated_at, courier_claim, courier_claimed_at
)
SELECT
  id, number, status, customer_name, phone, email, division, district, upazila,
  address, note, subtotal, discount, shipping_fee, total, coupon_code,
  payment_method, payment_status, payment_trx_id, payment_sender,
  NULL, NULL, courier, consignment_id, tracking_code,
  ip_hash, idempotency_key, created_at, updated_at, request_hash,
  courier_status, courier_status_updated_at, courier_claim, courier_claimed_at
FROM orders;

PRAGMA defer_foreign_keys = on;

-- Dropping the parent also cascades to order_items/order_events; their rows
-- were copied above and are restored immediately after the rename.
DROP TABLE orders;
ALTER TABLE orders_new RENAME TO orders;

INSERT INTO order_items (
  id, order_id, product_id, variant_id, title_snapshot, variant_snapshot,
  unit_price, qty, line_total, stock_tracked
)
SELECT
  id, order_id, product_id, variant_id, title_snapshot, variant_snapshot,
  unit_price, qty, line_total, stock_tracked
FROM _orders_items_backup;

INSERT INTO order_events (id, order_id, type, message, created_at)
SELECT id, order_id, type, message, created_at FROM _orders_events_backup;

DROP TABLE _orders_items_backup;
DROP TABLE _orders_events_backup;

CREATE UNIQUE INDEX orders_number_unique ON orders (number);
CREATE UNIQUE INDEX orders_idempotency_key_unique ON orders (idempotency_key);
CREATE UNIQUE INDEX idx_orders_payment_invoice ON orders (payment_invoice_id);
CREATE INDEX idx_orders_phone ON orders (phone, created_at);
CREATE INDEX idx_orders_status ON orders (status, created_at);
CREATE INDEX idx_orders_created_id ON orders (created_at desc, id desc);
CREATE INDEX idx_orders_status_created_id ON orders (status, created_at desc, id desc);
CREATE INDEX idx_orders_phone_created_id ON orders (phone, created_at desc, id desc);
CREATE INDEX idx_orders_phone_status_created_id ON orders (phone, status, created_at desc, id desc);
CREATE INDEX idx_orders_ip_created ON orders (ip_hash, created_at);
CREATE INDEX idx_orders_payment_trx ON orders (payment_method, payment_trx_id);

CREATE TRIGGER orders_duplicate_trx_insert
BEFORE INSERT ON orders
WHEN NEW.payment_trx_id IS NOT NULL
  AND NEW.payment_method IN ('bkash', 'nagad', 'uddoktapay')
  AND EXISTS (
    SELECT 1 FROM orders
     WHERE payment_method = NEW.payment_method
       AND payment_trx_id = NEW.payment_trx_id
  )
BEGIN
  SELECT RAISE(ABORT, 'duplicate_payment_trx');
END;

CREATE TRIGGER orders_duplicate_trx_update
BEFORE UPDATE OF payment_method, payment_trx_id ON orders
WHEN NEW.payment_trx_id IS NOT NULL
  AND NEW.payment_method IN ('bkash', 'nagad', 'uddoktapay')
  AND EXISTS (
    SELECT 1 FROM orders
     WHERE payment_method = NEW.payment_method
       AND payment_trx_id = NEW.payment_trx_id
       AND id <> NEW.id
  )
BEGIN
  SELECT RAISE(ABORT, 'duplicate_payment_trx');
END;
