/** CIV-7393: deleting or renaming a link takes every row under its name, in every table, and no other link's. */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { describe, expect, it } from 'vitest';
import { deleteLink, deleteLinkLog, LINK_TABLES, renameLink } from './linkTables';

const DIR = join(import.meta.dirname, '../migrations');

/** The real tables, from the migrations, with two links and a row for each in every table. */
function database() {
  const sql = new DatabaseSync(':memory:');
  for (const f of readdirSync(DIR).filter(f => f.endsWith('.sql')).sort()) sql.exec(readFileSync(join(DIR, f), 'utf8'));
  const columns = (t: string) => sql.prepare(`PRAGMA table_info(${t})`).all() as Array<{ name: string; type: string; notnull: number; dflt_value: unknown; pk: number }>;
  const add = (t: string, key: string, name: string) => {
    const cols = columns(t).filter(c => c.name === key || (c.notnull && c.dflt_value == null && !(c.pk && c.type === 'INTEGER')));
    sql.prepare(`INSERT INTO ${t} (${cols.map(c => c.name).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`).run(...cols.map(c => c.name === key ? name : c.type === 'INTEGER' ? 1 : `${name} ${c.name}`));
  };
  const tables = (sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as Array<{ name: string }>).map(t => t.name);
  const named = tables.filter(t => columns(t).some(c => c.name === 'tester'));
  for (const name of ['leaving', 'staying']) { add('testers', 'name', name); for (const t of named) add(t, 'tester', name); }
  const db = {
    prepare: (q: string) => ({ bind: (...a: string[]) => ({ q, a, first: async () => sql.prepare(q).get(...a) ?? null }) }),
    batch: async (all: Array<{ q: string; a: string[] }>) => all.map(({ q, a }) => ({ meta: { changes: Number(sql.prepare(q).run(...a).changes) } })),
  } as unknown as D1Database;
  const rows = (name: string) => Object.fromEntries(named.map(t => [t, (sql.prepare(`SELECT COUNT(*) AS n FROM ${t} WHERE tester = ?`).get(name) as { n: number }).n]));
  return { db, named, rows, add };
}
const each = (n: number) => Object.fromEntries([...LINK_TABLES].map(t => [t, n]));

describe('a link and the rows under its name', () => {
  it('lists every table in the migrations that holds a link\'s name', () => {
    expect([...LINK_TABLES].sort()).toEqual(database().named.sort());
  });
  it('deletes them all, and no other link\'s', async () => {
    const { db, rows } = database();
    expect(await deleteLink(db, 'leaving')).toEqual({ calls: 1, deleted: true });
    expect(rows('leaving')).toEqual(each(0));
    expect(rows('staying')).toEqual(each(1));
  });
  it('deletes only the log when only the log is asked for', async () => {
    const { db, rows } = database();
    expect(await deleteLinkLog(db, 'leaving')).toBe(1);
    expect(rows('leaving')).toEqual({ ...each(0), link_rows: 1 });
  });
  it('touches no rows when no link has the old name', async () => {
    const { db, rows, add } = database();
    add('connections', 'tester', 'new name');
    expect(await renameLink(db, 'mistyped', 'new name')).toEqual({ calls: 0, renamed: false });
    expect(rows('new name')).toEqual({ ...each(0), connections: 1 });
  });
  it('moves them all to a new name, never joined to what an earlier link of that name left', async () => {
    const { db, rows, add } = database();
    add('connections', 'tester', 'new name');
    expect(await renameLink(db, 'leaving', 'new name')).toEqual({ calls: 1, renamed: true });
    expect(rows('leaving')).toEqual(each(0));
    expect(rows('new name')).toEqual(each(1));
  });
});
