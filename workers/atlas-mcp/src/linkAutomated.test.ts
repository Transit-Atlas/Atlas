import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// CIV-5323: a link can be marked automated (a script's, not a person's) from the MCP page's toggle. The column defaults
// to not automated for every link, the settings update takes it like kind and dailyCap, and the list sends a boolean.
// No link is marked by name in code.
describe('automated links (CIV-5323)', () => {
  const src = readFileSync(join(__dirname, 'index.ts'), 'utf8');
  it('adds the column, not automated by default, and marks no link in the migration', () => {
    const migration = readFileSync(join(__dirname, '../migrations/0007_link_automated.sql'), 'utf8');
    expect(migration).toMatch(/ALTER TABLE testers ADD COLUMN automated INTEGER NOT NULL DEFAULT 0;/);
    expect(migration).not.toMatch(/UPDATE testers/);
  });
  it('takes automated in the settings update, only as true or false, and names it in the 400', () => {
    expect(src).toContain("sets.push('automated = ?'); values.push(body.automated ? 1 : 0);");
    expect(src).toContain("typeof body.automated !== 'boolean'");
    expect(src).toContain('Send kind, dailyCap, automated and/or link.');
  });
  it('lists automated as a boolean for every link', () => {
    expect(src).toMatch(/SELECT t\.name, t\.created_at[^']*t\.automated/);
    expect(src).toContain('automated: t.automated === 1');
  });
});
