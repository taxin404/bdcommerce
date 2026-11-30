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

    const renames = sql.match(/\bRENAME\b|\bALTER\s+TABLE\b[^;]*\bRENAME\b/gi) ?? [];
    const drops = sql.match(/\bDROP\s+(?:TABLE|VIEW|INDEX|TRIGGER)\b[^;]*/gi) ?? [];
    const alterDrops = sql.match(/\bALTER\s+TABLE\b[^;]*\bDROP\b[^;]*/gi) ?? [];

    expect(renames, `${file} renames a schema object`).toEqual([]);
    expect(alterDrops, `${file} drops a column`).toEqual([]);

    if (file === FTS_REBUILD_FILE) {
      expect(drops, `${file} should only drop the derived FTS table`).toEqual([KNOWN_FTS_DROP]);
    } else {
      expect(drops, `${file} drops a schema object`).toEqual([]);
    }
  });
});