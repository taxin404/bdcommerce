import { desc } from 'drizzle-orm';
import { index, integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

export const customers = sqliteTable(
  'customers',
  {
    id: integer('id').primaryKey(),
    email: text('email').notNull().unique(),
    name: text('name'),
    googleSub: text('google_sub').unique(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  () => [],
);

export const savedAddresses = sqliteTable(
  'saved_addresses',
  {
    id: integer('id').primaryKey(),
    customerId: integer('customer_id')
      .notNull()
      .references(() => customers.id, { onDelete: 'cascade' }),
    label: text('label'),
    name: text('name').notNull(),
    phone: text('phone').notNull(),
    division: text('division'),
    district: text('district'),
    upazila: text('upazila'),
    address: text('address').notNull(),
    isDefault: integer('is_default', { mode: 'boolean' }).notNull().default(false),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (table) => [index('idx_saved_addresses_customer').on(table.customerId, table.id)],
);

export const customerLoginTokens = sqliteTable(
  'customer_login_tokens',
  {
    tokenHash: text('token_hash').primaryKey(),
    email: text('email').notNull(),
    nonceHash: text('nonce_hash'),
    expiresAt: text('expires_at').notNull(),
    createdAt: text('created_at').notNull(),
    usedAt: text('used_at'),
  },
  (table) => [
    index('idx_login_tokens_email').on(table.email, desc(table.createdAt)),
    index('idx_login_tokens_expires').on(table.expiresAt),
  ],
);
