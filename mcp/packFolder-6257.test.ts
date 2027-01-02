import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { compressed } from '../pipeline/compressedFiles';
import { mcpPackOf, packFiles, splitPaths } from '../shared/mcpSplitStore';

// CIV-6257: a release's files don't fit in memory at once (the trial of December 26 ran out at 4 GB), so they are packed one pack at a time.
const log = vi.hoisted(() => [] as Array<{ did: 'read' | 'write'; file: string }>);
vi.mock('node:fs', async importOriginal => {
  const fs = await importOriginal<typeof import('node:fs')>();
  return {
    ...fs,
    readFileSync: ((file: string, ...rest: []) => { log.push({ did: 'read', file: String(file) }); return fs.readFileSync(file, ...rest); }) as typeof fs.readFileSync,
    writeFileSync: ((file: string, ...rest: [string]) => { log.push({ did: 'write', file: String(file) }); fs.writeFileSync(file, ...rest); }) as typeof fs.writeFileSync,
  };
});
const { packFolder, packHash } = await import('./packFolder');
const { folderReader } = await import('./folderReader');

const texts: Array<[string, string]> = [
  [splitPaths.manifest, { releaseId: 'release-a', builtAt: 'x', agencies: ['stm', 'ttc'] }],
  [splitPaths.summary('stm', 'Weekday'), [{ name: '51' }]],
  ...['stm', 'ttc'].flatMap(slug => [
    ...(['Weekday', 'Saturday'] as const).flatMap(day => ['51', '80', 'id:3'].map(r => [splitPaths.rows(slug, day, r), { rows: [`${slug} ${day} ${r} Montréal`] }])),
    [splitPaths.timetableShard(slug, 0), { places: { a: [1] } }], [splitPaths.timetableShard(slug, 1), { places: { b: [2] } }],
    [splitPaths.historyRoute(slug, 0), { routeShortName: '51' }],
  ] as Array<[string, unknown]>),
].map(([path, value]) => [path as string, JSON.stringify(value)]);

let dir = '';
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'pack-folder-'));
  for (const [path, text] of texts) { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), text); }
  log.length = 0;
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it('makes the same files, byte for byte, as packing every file at once', async () => {
  const atOnce = new Map(packFiles(texts, packHash).map(([path, text]) => [path, path === splitPaths.manifest ? JSON.stringify({ ...JSON.parse(text), packs: true }) : text]));
  expect(await packFolder(dir)).toMatchObject({ before: texts.length, after: atOnce.size, packed: 18 });
  const onDisk = readdirSync(dir, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => join(e.parentPath, e.name));
  expect(new Map(onDisk.map(f => [relative(dir, f), readFileSync(f, 'utf8')]))).toEqual(atOnce);
});

it('CIV-7969: compressed, makes the same files again from the same build, each pack smaller and every other file as it was', async () => {
  const long = 'a long line of stops, '.repeat(200);
  const path = splitPaths.rows('stm', 'Weekday', '51');
  writeFileSync(join(dir, path), JSON.stringify({ rows: [long] }));
  const fresh = () => { const copy = mkdtempSync(join(tmpdir(), 'pack-folder-')); cpSync(dir, copy, { recursive: true }); return copy; };
  const copies = [fresh(), fresh()];
  try {
    const [one, two] = [await packFolder(copies[0], compressed), await packFolder(copies[1], compressed)];
    expect(one).toEqual(two);
    expect(one.packed).toBe(18);
    expect(one.packBytes).toBeLessThan(one.plainBytes);
    const names = copies.map(c => readdirSync(c, { recursive: true }).map(String).sort());
    expect(names[0]).toEqual(names[1]);
    expect(readFileSync(join(copies[0], splitPaths.summary('stm', 'Weekday')), 'utf8')).toBe(JSON.stringify([{ name: '51' }]));
    expect(await folderReader(copies[0])(path)).toEqual({ rows: [long] });
  } finally { for (const c of copies) rmSync(c, { recursive: true, force: true }); }
});

it('reads a pack\'s files only once the pack before it is written, and never reads a file that is not packed', async () => {
  await packFolder(dir);
  const packOf = (file: string) => mcpPackOf(relative(dir, file))?.pack;
  const packs = new Set(texts.map(([path]) => mcpPackOf(path)?.pack).filter(Boolean));
  expect(packs.size).toBe(6);
  /** Packs whose files are read and whose own files aren't written yet: what is held in memory. */
  const held = new Set<string>();
  let most = 0;
  for (const { did, file } of log) {
    const pack = packOf(file);
    if (did === 'read' && pack) { held.add(pack); most = Math.max(most, held.size); }
    if (did === 'write' && file.endsWith('.pack.json')) held.delete(relative(dir, file).replace(/\.json$/, ''));
  }
  expect(most).toBe(1);
  expect(log.filter(l => l.did === 'read').map(l => relative(dir, l.file))).not.toContain(splitPaths.summary('stm', 'Weekday'));
});

it('has 8 GB in every run that packs a whole release, as a second safety', () => {
  for (const [file, runs] of [['refresh-feeds.yml', 1], ['vercel-daily-deploy.yml', 1], ['rebuild-release.yml', 2]] as const) {
    const text = readFileSync(join(import.meta.dirname, '../.github/workflows', file), 'utf8');
    const steps = text.split(/\n {6}- /).filter(step => /npx tsx mcp\/releaseMcpFiles\.ts/.test(step) && !step.includes('--upload-built')); // which only sends what the build step packed
    expect(steps, file).toHaveLength(runs);
    // The rebuild sets it for each whole job.
    const jobWide = text.match(/^ {6}NODE_OPTIONS: --max-old-space-size=8192$/gm)?.length ?? 0;
    if (jobWide) expect(jobWide, file).toBe(runs);
    else for (const step of steps) expect(step, file).toContain('NODE_OPTIONS: --max-old-space-size=8192\n');
  }
});
