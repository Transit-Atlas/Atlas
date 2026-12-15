import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// CIV-5746 (the one-week bar, CIV-3490): GRT's fix needed a hand deploy, as no workflow deployed the Live recorder. Every
// Worker under workers/ is deployed by the daily deploy at the site's commit; the recorder by its own config.
const ROOT = resolve(import.meta.dirname, '../..');
const deploy = readFileSync(join(ROOT, '.github/workflows/vercel-daily-deploy.yml'), 'utf8');
// CIV-6007: the test copy of the site, which nothing public uses; cloudflare-site-test.yml deploys it when someone runs it.
const BY_HAND = new Set(['atlas-site-test']);

describe('the daily deploy deploys every Worker (CIV-5746)', () => {
  const workers: string[] = readdirSync(join(ROOT, 'workers')).filter((d: string) => {
    const dir = join(ROOT, 'workers', d);
    return statSync(dir).isDirectory() && d !== '__tests__' && !BY_HAND.has(d) && readdirSync(dir).some((f: string) => /^wrangler\.(jsonc|json|toml)$|^wrangler\..+\.toml$/.test(f));
  });
  it('finds the Workers', () => {
    expect(workers).toEqual(expect.arrayContaining(['atlas-mcp', 'atlas-live-read', 'daily-deploy-cron', 'gtfs-rt-archiver']));
  });
  it.each(workers)('%s has a deploy step', (w: string) => {
    expect(deploy).toMatch(new RegExp(`working-directory: workers/${w}\\n\\s+(env:[\\s\\S]*?)?run: [^\\n]*wrangler@[\\d.]+ deploy`));
  });
  it('the Live recorder deploys from wrangler.recorder.toml, the config that reads liveArchiveFeeds', () => {
    expect(existsSync(join(ROOT, 'workers/gtfs-rt-archiver/wrangler.recorder.toml'))).toBe(true);
    expect(deploy).toContain('working-directory: workers/gtfs-rt-archiver\n        run: npx --yes wrangler@4.164.0 deploy -c wrangler.recorder.toml');
  });
});
