import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import { RECORDER_TOML } from '../live/recorder-daily-deploy';

// CIV-5746 (the one-week bar, CIV-3490): GRT's fix needed a hand deploy, as no workflow deployed the Live recorder. Every
// Worker under workers/ is deployed by the daily deploy at the site's commit; the recorder by its own config.
const ROOT = resolve(import.meta.dirname, '../..');
const deploy = readFileSync(join(ROOT, '.github/workflows/vercel-daily-deploy.yml'), 'utf8');
// CIV-6007: the test copy of the site, which nothing public uses; cloudflare-site-test.yml deploys it when someone runs it.
const BY_HAND = new Set(['atlas-site-test']);
const RECORDER = 'gtfs-rt-archiver';

describe('the daily deploy deploys every Worker (CIV-5746)', () => {
  const workers: string[] = readdirSync(join(ROOT, 'workers')).filter((d: string) => {
    const dir = join(ROOT, 'workers', d);
    return statSync(dir).isDirectory() && d !== '__tests__' && !BY_HAND.has(d) && readdirSync(dir).some((f: string) => /^wrangler\.(jsonc|json|toml)$|^wrangler\..+\.toml$/.test(f));
  });
  it('finds the Workers', () => {
    expect(workers).toEqual(expect.arrayContaining(['atlas-mcp', 'atlas-live-read', 'daily-deploy-cron', 'gtfs-rt-archiver']));
  });
  it.each(workers.filter(w => w !== RECORDER))('%s has a deploy step', (w: string) => {
    expect(deploy).toMatch(new RegExp(`working-directory: workers/${w}\\n\\s+(env:[\\s\\S]*?)?run: [^\\n]*wrangler@[\\d.]+ deploy`));
  });
  // CIV-7774: a plain deploy step replaced it every morning first, inside the packing minutes and with nothing to roll back to.
  it('the Live recorder deploys once, only through the step that checks it, from the config that reads liveArchiveFeeds', () => {
    expect(existsSync(join(ROOT, RECORDER_TOML))).toBe(true);
    const steps = Object.values((load(deploy) as { jobs: Record<string, { steps?: { id?: string; if?: string; run?: string; 'working-directory'?: string }[] }> }).jobs).flatMap(j => j.steps ?? []);
    expect(steps.filter(s => s['working-directory']?.includes(RECORDER) || /wrangler\.recorder|deploy-recorder|deploy:recorder/.test(s.run ?? ''))).toEqual([]);
    const guarded = steps.filter(s => s.run?.includes('recorder-daily-deploy.ts'));
    expect(guarded).toHaveLength(1);
    expect(guarded[0].if).toContain("steps.recorder_types.outcome == 'success'");
    expect(steps.find(s => s.id === 'recorder_types')!.run).toBe('npx tsc --noEmit -p tsconfig.workers.json');
    expect(readFileSync(join(ROOT, 'scripts/live/deploy-recorder.sh'), 'utf8')).toMatch(/wrangler@[\d.]+ deploy -c wrangler\.recorder\.toml/);
  });
});
