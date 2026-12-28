/**
 * CIV-7821: saves the Live report files that are published now, so the next report can carry their older trend weeks forward
 * (live-publish.ts --previous) and the summary can compare. Only a file that isn't in storage counts as not published: the folder's
 * own list says which are there, and a listed file that can't be read stops the report before anything is published.
 *
 *   npx tsx scripts/live/live-published-files.ts ttc --out <dir>     one list, then one read per published file (read-only keys)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { ranDirectly } from '../lib/ranDirectly';

export interface PublishedStore {
  /** The file names directly under a prefix. */
  list: (prefix: string) => Promise<string[]>;
  /** A file's text; null when it isn't there; throws on any other failure. */
  get: (key: string) => Promise<string | null>;
}

const AT_ONCE = 8;

/** Saves every published report file to `out` and returns their names; none on a first publish. */
export async function savePublished(agency: string, out: string, store: PublishedStore): Promise<string[]> {
  if (!/^[a-z0-9-]+$/.test(agency)) throw new Error(`live-published-files: bad agency "${agency}"`);
  const prefix = `atlas/live/${agency}/`;
  const names = (await store.list(prefix)).filter(n => /^[A-Za-z0-9]+\.json$/.test(n)).sort();
  if (names.length && !names.includes('manifest.json')) throw new Error('live-published-files: files are published but their manifest.json is not. Nothing was built.');
  mkdirSync(out, { recursive: true });
  for (let i = 0; i < names.length; i += AT_ONCE) {
    await Promise.all(names.slice(i, i + AT_ONCE).map(async name => {
      const text = await store.get(`${prefix}${name}`);
      if (text == null) throw new Error(`live-published-files: ${name} is listed as published but could not be read. Nothing was built.`);
      writeFileSync(join(out, name), text);
    }));
  }
  return names;
}

async function main() {
  await import('../../pipeline/loadEnv.js');
  const argv = process.argv.slice(2);
  assertKnownFlags(argv, { '--out': 'value' });
  const out = argv[argv.indexOf('--out') + 1];
  if (!argv[0] || argv[0].startsWith('--') || !argv.includes('--out') || !out) throw new Error('live-published-files: give the agency, then --out <dir>');
  const { r2Get, r2ListOneLevel } = await import('../../pipeline/r2.js');
  const names = await savePublished(argv[0], resolve(out), {
    list: async prefix => (await r2ListOneLevel(prefix)).objects.map(o => o.key.slice(prefix.length)),
    get: r2Get,
  });
  console.log(names.length ? `Published files saved: ${names.length} (1 list, ${names.length} reads).` : 'Nothing is published yet (1 list).');
}

if (ranDirectly(import.meta.url)) await main();
