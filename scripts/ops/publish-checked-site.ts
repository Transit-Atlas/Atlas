#!/usr/bin/env npx tsx
/**
 * CIV-7305: puts a new build of the site on its Cloudflare Worker only once that build has passed its checks.
 *
 *   npx tsx scripts/ops/publish-checked-site.ts --config <wrangler file> --url <the Worker's workers.dev address> --dist <build> --sha <commit>
 *
 * 1. The build is uploaded as a new version that no visitor gets.
 * 2. It is put beside the version serving now, with 0% of visitors, so a request can ask for it by name.
 * 3. Every address is checked on it (site-compare.ts), each answer confirmed to come from the new version.
 * 4. Only then does it get every visitor, and the same check runs again as a visitor sees it.
 * If step 3 or 4 fails, the version that was serving gets every visitor again and this exits 1, so the run is red.
 *
 * It sets no route and no address: `wrangler versions deploy` changes only which version answers. Run by
 * cloudflare-site-test.yml; needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
 */
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { SITE_TEST_DATA_PATH, apiPath } from '../../shared/rules/paths.ts';
import { askVersion, checkAgainstBuild, noindexMiss, type AskedVersion } from './site-compare.ts';

const WRANGLER = 'wrangler@4.164.0';
/** Cloudflare's own header for asking one Worker for one version of itself. */
const OVERRIDE_HEADER = 'Cloudflare-Workers-Version-Overrides';
const VERSION_ID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

export interface PublishSteps {
  /** The one version every visitor gets now. */
  serving(): Promise<string>;
  /** Uploads the build and returns its version; no visitor gets it. */
  upload(): Promise<string>;
  /** Says which versions answer, and the share of visitors each gets. */
  share(versions: readonly (readonly [id: string, percent: number])[]): Promise<void>;
  /** Throws with the reasons when the version isn't right: asked for by name, or as a visitor gets it. */
  check(id: string, how: 'by name' | 'as a visitor'): Promise<void>;
  say(line: string): void;
}

/** The new version, public; throws, with the old one serving again, when it isn't fit to be. */
export async function publishWhenChecked(steps: PublishSteps): Promise<string> {
  const old = await steps.serving();
  steps.say(`Serving now: ${old}`);
  const fresh = await steps.upload();
  if (fresh === old) throw new Error(`The upload gave back the version already serving (${old}); nothing was checked or changed.`);
  steps.say(`Uploaded, not public: ${fresh}`);
  let shared = false, open = false;
  try {
    shared = true;
    await steps.share([[old, 100], [fresh, 0]]);
    await steps.check(fresh, 'by name');
    steps.say(`Checked before any visitor got it: ${fresh}`);
    open = true;
    await steps.share([[fresh, 100]]);
    await steps.check(fresh, 'as a visitor');
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    const when = open ? 'was public for a moment and failed there' : 'was never public';
    if (shared) {
      try { await steps.share([[old, 100]]); } catch (undo) {
        throw new Error(`${why}\nPUTTING THE OLD VERSION BACK ALSO FAILED (${undo instanceof Error ? undo.message : String(undo)}). Read which version is serving: it should be ${old}.`);
      }
    }
    throw new Error(`${why}\nThe new build ${when}. The version from before, ${old}, serves every visitor.`);
  }
  steps.say(`Public and checked: ${fresh}`);
  return fresh;
}

/** The version with every visitor in `wrangler deployments status --json`. */
export function servingVersion(json: string): string {
  const { versions } = JSON.parse(json.slice(json.indexOf('{'))) as { versions: { version_id: string; percentage: number }[] };
  const all = versions.filter(v => v.percentage === 100);
  if (all.length !== 1 || !VERSION_ID.test(all[0].version_id)) throw new Error(`No single version gets every visitor now (${versions.map(v => `${v.version_id} ${v.percentage}%`).join(', ') || 'none'}), so there is nothing to go back to. Nothing was changed.`);
  return all[0].version_id;
}

/** The new version's id in the file wrangler writes its results to. */
export function uploadedVersion(lines: string): string {
  const line = lines.split('\n').filter(Boolean).map(l => JSON.parse(l) as { type?: string; version_id?: string | null }).find(l => l.type === 'version-upload');
  if (!line?.version_id || !VERSION_ID.test(line.version_id)) throw new Error('wrangler gave no version for the upload. Nothing was made public.');
  return line.version_id;
}

export const workerName = (config: string): string => {
  const name = /^\s*"name":\s*"([a-z0-9-]+)"/m.exec(config)?.[1];
  if (!name) throw new Error('The wrangler file names no Worker.');
  return name;
};

/** What a request sends to be answered by `id`; nothing once it is public. */
export const versionToAsk = (worker: string, id: string, how: 'by name' | 'as a visitor'): AskedVersion =>
  ({ id, headers: how === 'by name' ? { [OVERRIDE_HEADER]: `${worker}="${id}"` } : {} });

/** The first request waits up to two minutes: Cloudflare takes a while to pass a new version on. */
const FIRST_TRIES = 24;

/** Everything a version must get right. Every answer must come from it, or askVersion throws. */
export async function checkVersion(url: string, dist: string, sha: string, version: AskedVersion, say: (line: string) => void, waitMs?: number): Promise<void> {
  const bad: string[] = [];
  // The test copies read the map data through this path, so it must load too (CIV-6007).
  const data = `${SITE_TEST_DATA_PATH}/atlas/release.json`;
  const got = await askVersion(url, { path: data }, version, waitMs, FIRST_TRIES);
  if (got.status !== 200) bad.push(`MISS ${data}: status ${got.status}, expected 200`);
  const tag = noindexMiss(url, got.noindex);
  if (tag) bad.push(`MISS ${data}: ${tag}`);
  const { json } = await askVersion(url, { path: apiPath('version') }, version, waitMs);
  if (!json?.includes(`"${sha}"`)) bad.push(`MISS ${apiPath('version')}: ${json ?? 'no answer to read'}, expected commit ${sha}`);
  const { missed, lines } = await checkAgainstBuild(url, dist, version, waitMs);
  for (const line of [...bad, ...lines]) say(line);
  if (missed + bad.length) throw new Error(`${missed + bad.length} answers are wrong on ${url}; the MISS lines above name them.`);
}

async function main(): Promise<void> {
  const arg = (name: string): string => { const i = process.argv.indexOf(name), v = i >= 0 ? process.argv[i + 1] : undefined; if (!v) throw new Error(`${name} is needed`); return v; };
  const config = resolve(arg('--config')), url = arg('--url'), dist = resolve(arg('--dist')), sha = arg('--sha');
  const worker = workerName(readFileSync(config, 'utf8'));
  const say = (line: string) => console.log(line);
  const wrangler = async (args: string[], env: Record<string, string> = {}): Promise<string> => {
    const { stdout } = await promisify(execFile)('npx', ['--yes', WRANGLER, ...args, '-c', basename(config)], { cwd: dirname(config), env: { ...process.env, ...env }, maxBuffer: 64 * 1024 * 1024 });
    return stdout;
  };
  const results = mkdtempSync(join(tmpdir(), 'atlas-publish-'));
  try {
    await publishWhenChecked({
      serving: async () => servingVersion(await wrangler(['deployments', 'status', '--json'])),
      upload: async () => {
        const file = join(results, 'upload.ndjson');
        // /api/version answers this build's commit, as Vercel's does.
        await wrangler(['versions', 'upload', '--var', `VERCEL_GIT_COMMIT_SHA:${sha}`, '--message', sha], { WRANGLER_OUTPUT_FILE_PATH: file });
        return uploadedVersion(readFileSync(file, 'utf8'));
      },
      share: async versions => { await wrangler(['versions', 'deploy', ...versions.map(([id, percent]) => `${id}@${percent}`), '--message', sha, '--yes']); },
      check: async (id, how) => checkVersion(url, dist, sha, versionToAsk(worker, id, how), say),
      say,
    });
  } finally { rmSync(results, { recursive: true, force: true }); }
}

if (process.argv[1]?.endsWith('publish-checked-site.ts')) {
  main().catch((error: unknown) => {
    const text = error instanceof Error ? error.message : String(error);
    console.log(`::error::${text.replace(/\n/g, '%0A')}`);
    process.exit(1);
  });
}
