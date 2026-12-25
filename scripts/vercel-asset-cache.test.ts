/**
 * Guard: only a real build file with its fingerprint in its name is kept for a year. On Cloudflare the Worker says so
 * (HASHED_FILE). vercel.json can't tell a real file from a missing one, so it may give no long life to anything there
 * (CIV-6012: a browser kept a "not found" for the main script and stayed blank). Every other file (index.html,
 * release.json, data, and the hand-placed images in public/assets) is asked for again, so new deploys show up.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { HASHED_FILE } from '../workers/atlas-site-test/src/vercelDefaults';
import { headersFor, type VercelConfig } from '../workers/atlas-site-test/src/vercelRules';

const ROOT = resolve(__dirname, '..');
const config = JSON.parse(readFileSync(resolve(ROOT, 'vercel.json'), 'utf8')) as VercelConfig;
const HASHED = ['/assets/index-DKrfZp8I.js', '/assets/index-DCJCrhxr.css', '/assets/maplibre-a_B-9xYz.js', '/assets/worker-Ab12Cd34.js'];

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const full = join(dir, name);
    return statSync(full).isDirectory() ? walk(full) : [full];
  });
}

describe('how long a build file is kept', () => {
  it('vercel.json sets no life for a build file, so Vercel never has a browser keep a missing one', () => {
    for (const path of HASHED) {
      const url = new URL(path, 'https://site.example');
      expect([...headersFor(config, new Request(url), url)].filter(([k]) => /cache-control/i.test(k)), path).toEqual([]);
    }
  });

  it('knows a fingerprinted build file from every other file', () => {
    for (const path of HASHED) expect(path, path).toMatch(HASHED_FILE);
    const publicFiles = walk(resolve(ROOT, 'public')).map(f => `/${relative(resolve(ROOT, 'public'), f)}`);
    for (const path of [...publicFiles, '/', '/index.html', '/release.json', '/assets/', '/assets/index.js']) {
      expect(path, path).not.toMatch(HASHED_FILE);
    }
  });
});
