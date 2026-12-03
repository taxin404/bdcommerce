import { desc, sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';
import { customers } from './accounts';

export const orders = sqliteTable(
  'orders',
  {
    id: integer('id').primaryKey(),
    number: text('number').notNull().unique(),
    status: text('status', {
      enum: ['pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned'],
    })
      .notNull()
      .default('pending'),
    customerName: text('customer_name').notNull(),
    phone: text('phone').notNull(),
    email: text('email'),
    division: text('division'),
    district: text('district'),
    upazila: text('upazila'),
    address: text('address').notNull(),
    note: text('note'),
    subtotal: integer('subtotal').notNull(),
    discount: integer('discount').notNull().default(0),
    shippingFee: integer('shipping_fee').notNull(),
    total: integer('total').notNull(),
    couponCode: text('coupon_code'),
    paymentMethod: text('payment_method', {
      enum: ['cod', 'bkash', 'nagad', 'uddoktapay'],
    }).notNull(),
    paymentStatus: text('payment_status', {
      enum: ['unpaid', 'pending_verification', 'paid', 'refunded'],
    })
      .notNull()
      .default('unpaid'),
    paymentTrxId: text('payment_trx_id'),
    paymentSender: text('payment_sender'),
    paymentInvoiceId: text('payment_invoice_id'),
    paymentUrl: text('payment_url'),
    courier: text('courier'),
    consignmentId: text('consignment_id'),
    trackingCode: text('tracking_code'),
    courierStatus: text('courier_status'),
    courierStatusUpdatedAt: text('courier_status_updated_at'),
    courierClaim: text('courier_claim'),
    courierClaimedAt: text('courier_claimed_at'),
    ipHash: text('ip_hash'),
    idempotencyKey: text('idempotency_key').unique(),
    customerId: integer('customer_id').references(() => customers.id, {
      onDelete: 'set null',
    }),
    requestHash: text('request_hash'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [
    index('idx_orders_phone').on(table.phone, table.createdAt),
    index('idx_orders_status').on(table.status, table.createdAt),
    index('idx_orders_created_id').on(desc(table.createdAt), desc(table.id)),
    index('idx_orders_status_created_id').on(
      table.status,
      desc(table.createdAt),
      desc(table.id),
    ),
    index('idx_orders_phone_created_id').on(
      table.phone,
      desc(table.createdAt),
      desc(table.id),
    ),
    index('idx_orders_phone_status_created_id').on(
      table.phone,
      table.status,
      desc(table.createdAt),
      desc(table.id),
    ),
    index('idx_orders_ip_created').on(table.ipHash, table.createdAt),
    index('idx_orders_customer_created').on(
      table.customerId,
      desc(table.createdAt),
      desc(table.id),
    ),
    index('idx_orders_payment_trx').on(table.paymentMethod, table.paymentTrxId),
    index('idx_orders_payment_trx_global').on(table.paymentTrxId),
    uniqueIndex('idx_orders_payment_invoice').on(table.paymentInvoiceId),
    check(
      'orders_status_check',
      sql`${table.status} in ('pending', 'confirmed', 'shipped', 'delivered', 'cancelled', 'returned')`,
    ),
    check(
      'orders_payment_method_check',
      sql`${table.paymentMethod} in ('cod', 'bkash', 'nagad', 'uddoktapay')`,
    ),
    check(
      'orders_payment_status_check',
      sql`${table.paymentStatus} in ('unpaid', 'pending_verification', 'paid', 'refunded')`,
    ),
  ],
);

export const orderItems = sqliteTable(
  'order_items',
  {
    id: integer('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    productId: integer('product_id'),
    variantId: integer('variant_id'),
    titleSnapshot: text('title_snapshot').notNull(),
    variantSnapshot: text('variant_snapshot'),
    unitPrice: integer('unit_price').notNull(),
    qty: integer('qty').notNull(),
    lineTotal: integer('line_total').notNull(),
    stockTracked: integer('stock_tracked').notNull().default(0),
  },
  (table) => [index('idx_items_order').on(table.orderId)],
);

export const orderEvents = sqliteTable(
  'order_events',
  {
    id: integer('id').primaryKey(),
    orderId: integer('order_id')
      .notNull()
      .references(() => orders.id, { onDelete: 'cascade' }),
    type: text('type').notNull(),
    message: text('message'),
    createdAt: text('created_at').notNull(),
  },
  (table) => [index('idx_events_order').on(table.orderId)],
);

export const coupons = sqliteTable(
  'coupons',
  {
    code: text('code').primaryKey(),
    type: text('type', { enum: ['percent', 'fixed'] }).notNull(),
    value: integer('value').notNull(),
    minSubtotal: integer('min_subtotal').notNull().default(0),
    maxUses: integer('max_uses'),
    used: integer('used').notNull().default(0),
    startsAt: text('starts_at'),
    endsAt: text('ends_at'),
    active: integer('active', { mode: 'boolean' }).notNull().default(true),
  },
  (table) => [check('coupons_type_check', sql`${table.type} in ('percent', 'fixed')`)],
);

export const blocklist = sqliteTable('blocklist', {
  phone: text('phone').primaryKey(),
  reason: text('reason'),
  createdAt: text('created_at').notNull(),
});

/** Phones that must pay in advance instead of using cash on delivery. */
export const phoneFlags = sqliteTable('phone_flags', {
  phone: text('phone').primaryKey(),
  reason: text('reason'),
  createdAt: text('created_at').notNull(),
});
