import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCP_UPLOAD_CONCURRENCY, uploadProblems } from './uploadCheck';

describe('MCP files upload check (CIV-5857)', () => {
  it('names every missing or wrong-size file, and nothing when the listing matches', () => {
    const local = new Map([['p/a.json', 10], ['p/b.json', 20], ['p/c.json', 30]]);
    expect(uploadProblems(local, new Map([['p/a.json', 10], ['p/b.json', 20], ['p/c.json', 30], ['p/old.json', 5]]))).toEqual([]);
    expect(uploadProblems(local, new Map([['p/a.json', 10], ['p/c.json', 29]]))).toEqual(['p/b.json: missing', 'p/c.json: 29 bytes in R2, 30 built']);
    expect(uploadProblems(local, new Map([['p/a.json', null], ['p/b.json', 20], ['p/c.json', 30]]))).toEqual(['p/a.json: null bytes in R2, 10 built']);
  });

  it('uploads at the shared concurrency and checks the listing before the manifest goes up', () => {
    expect(MCP_UPLOAD_CONCURRENCY).toBe(24);
    const src = readFileSync(new URL('./releaseMcpFiles.ts', import.meta.url), 'utf8');
    expect(src).toContain('MCP_UPLOAD_CONCURRENCY)');
    expect(src.indexOf('uploadProblems(')).toBeGreaterThan(-1);
    expect(src.indexOf('uploadProblems(')).toBeLessThan(src.indexOf('splitPaths.manifest), join(out, splitPaths.manifest)'));
  });
});
