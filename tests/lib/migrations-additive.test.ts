import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Migrations may run before the new Worker code is live, so they must stay
 * compatible with the previously deployed code. New migrations may add tables,
 * columns, indexes, triggers, or data backfills, but must not drop or rename
 * anything in the same release.
 *
 * 0005 is the one historical exception: it rebuilt the derived FTS5 search
 * index (no user data) when the admin search started indexing slugs.
 */
const FTS_REBUILD_FILE = '0005_product_fts_admin.sql';
const KNOWN_FTS_DROP = 'DROP TABLE product_fts';

/**
 * Owner-approved exceptions, keyed by migration filename. Each entry lists the
 * exact destructive statement(s) that migration may contain.
 *
 * Adding an entry requires explicit owner approval and a documented plan in
 * doc/DECISIONS.md. The Phase 8P UddoktaPay rebuild is the approved exception
 * for the payment_method CHECK; see the Phase 8P entry in DECISIONS.
 */
interface ApprovedSchemaException {
  drops: string[];
  renames: string[];
}

const APPROVED_SCHEMA_EXCEPTIONS: Record<string, ApprovedSchemaException> = {
  [FTS_REBUILD_FILE]: { drops: [KNOWN_FTS_DROP], renames: [] },
  // Phase 8P: widen the payment_method CHECK for UddoktaPay. The table is
  // rebuilt atomically; child rows are backed up and restored, and the old
  // Worker stays compatible because every old column keeps its meaning.
  '0012_uddoktapay.sql': {
    drops: [
      'DROP TABLE orders',
      'DROP TABLE _orders_items_backup',
      'DROP TABLE _orders_events_backup',
    ],
    renames: ['ALTER TABLE orders_new RENAME TO orders'],
  },
};

function sqlWithoutComments(sql: string): string {
  return sql.replace(/--[^\n]*/g, '');
}

describe('migrations are additive and compatible with the previous code', () => {
  const files = readdirSync('migrations')
    .filter((file) => file.endsWith('.sql'))
    .sort();

  it('has migrations to check', () => {
    expect(files.length).toBeGreaterThan(0);
  });

  it.each(files)('%s', (file) => {
    const sql = sqlWithoutComments(readFileSync(join('migrations', file), 'utf8'));

    const renames = sql.match(/\bALTER\s+TABLE\b[^;]*\bRENAME\b[^;]*/gi) ?? [];
    const drops = sql.match(/\bDROP\s+(?:TABLE|VIEW|INDEX|TRIGGER)\b[^;]*/gi) ?? [];
    const alterDrops = sql.match(/\bALTER\s+TABLE\b[^;]*\bDROP\b[^;]*/gi) ?? [];

    const approved = APPROVED_SCHEMA_EXCEPTIONS[file] ?? { drops: [], renames: [] };

    expect(renames, `${file} renames a schema object`).toEqual(approved.renames);
    expect(alterDrops, `${file} drops a column`).toEqual([]);
    expect(drops, `${file} drops a schema object without an approved exception`).toEqual(
      approved.drops,
    );
  });
});