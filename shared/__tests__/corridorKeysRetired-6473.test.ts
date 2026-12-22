/**
 * CIV-6473 (Refactor everything, CIV-4858/CIV-5347): the shared filters no longer skip '-corridors' layer keys. The app
 * stopped loading corridor agency files (the Corridors view is retired), the MCP's disk store never loads them, and the
 * audit scripts key layers by agency slug, so no reader builds such a layer.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === '__tests__' ? [] : files(p);
    return /\.(ts|tsx)$/.test(name) ? [p] : [];
  });
}

describe('shared code has no corridor layer-key handling (CIV-6473)', () => {
  it("no shared file skips or strips a '-corridors' layer key", () => {
    const hits = files('shared').filter(f => /endsWith\('-corridors'\)|-corridors\$\//.test(readFileSync(f, 'utf8')));
    expect(hits).toEqual([]);
  });
});
