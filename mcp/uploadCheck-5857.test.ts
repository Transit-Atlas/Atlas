import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { MCP_FILE_CACHE_SECONDS, MCP_UPLOAD_CONCURRENCY, filesToSend, uploadProblems, type BuiltFile, type ListedFile } from './uploadCheck';

const file = (text: string): BuiltFile => ({ size: text.length, md5: createHash('md5').update(text).digest('hex') });
const listed = (text: string): ListedFile => ({ size: text.length, etag: file(text).md5 });
const src = readFileSync(new URL('./releaseMcpFiles.ts', import.meta.url), 'utf8');

describe('MCP files upload check (CIV-5857)', () => {
  const built = new Map([['p/a.json', file('aaa')], ['p/b.json', file('bbbb')], ['p/c.json', file('ccccc')]]);

  it('names every missing, short or different file, and nothing when the listing matches', () => {
    expect(uploadProblems(built, new Map([['p/a.json', listed('aaa')], ['p/b.json', listed('bbbb')], ['p/c.json', listed('ccccc')], ['p/old.json', listed('x')]]))).toEqual([]);
    expect(uploadProblems(built, new Map([['p/a.json', listed('aaX')], ['p/c.json', listed('cccc')]]))).toEqual(['p/a.json: other content in R2 than built', 'p/b.json: missing', 'p/c.json: 4 bytes in R2, 5 built']);
    expect(uploadProblems(new Map([['p/a.json', file('aaa')]]), new Map([['p/a.json', { size: null }]]))).toEqual(['p/a.json: null bytes in R2, 3 built']);
  });

  it('a file sent in parts has no content hash to compare, so its size is checked', () => {
    expect(uploadProblems(new Map([['p/a.json', file('aaa')]]), new Map([['p/a.json', { size: 3, etag: `${file('zzz').md5}-4` }]]))).toEqual([]);
  });

  it('uploads at the shared concurrency and checks the listing before the manifest goes up', () => {
    expect(MCP_UPLOAD_CONCURRENCY).toBe(24);
    expect(src).toContain('MCP_UPLOAD_CONCURRENCY)');
    const check = src.indexOf('uploadProblems(built, await inR2())');
    expect(check).toBeGreaterThan(src.indexOf('await runWithConcurrency(send.map('));
    expect(check).toBeLessThan(src.indexOf("await r2PutFile(`${prefix}/${splitPaths.manifest}`"));
  });
});

describe('only changed MCP files are sent (CIV-6257)', () => {
  it('sends a new file, a changed one of the same size, and one with no content hash; skips the same content', () => {
    const built = new Map([['p/same.json', file('same')], ['p/new.json', file('new')], ['p/edited.json', file('every 10')], ['p/parts.json', file('big')], ['p/nohash.json', file('none')]]);
    const there = new Map<string, ListedFile>([
      ['p/same.json', listed('same')], ['p/edited.json', listed('every 12')], ['p/parts.json', { size: 3, etag: `${file('big').md5}-2` }], ['p/nohash.json', { size: 4, etag: null }],
    ]);
    expect(filesToSend(built, there)).toEqual(['p/new.json', 'p/edited.json', 'p/parts.json', 'p/nohash.json']);
    expect(filesToSend(built, new Map())).toEqual([...built.keys()]);
  });

  it('every MCP file is sent with one short cache time, recorded in the manifest, and a folder without the record is sent whole', () => {
    expect(MCP_FILE_CACHE_SECONDS).toBe(300);
    expect(src).toContain('max-age=${MCP_FILE_CACHE_SECONDS}');
    expect(src).not.toContain('IMMUTABLE_CACHE_CONTROL');
    expect(src).toContain('cacheSeconds === MCP_FILE_CACHE_SECONDS');
    expect(src).toMatch(/return sameCache \? filesToSend\(built, await inR2\(\)\) : \[\.\.\.built\.keys\(\)\]/);
  });
});
