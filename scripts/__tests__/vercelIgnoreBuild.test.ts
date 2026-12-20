import { execFileSync, spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

// scripts/vercel-ignore-build.sh is vercel.json's ignoreCommand: exit 0 skips the Vercel build, exit 1 builds.
const script = resolve(__dirname, '../vercel-ignore-build.sh');

// #1576: every case makes git commits in a temp repo and runs the script; under a loaded full run that passed
// vitest's 5 s default, so the cases get 30 s.
describe('vercel-ignore-build.sh', { timeout: 30_000 }, () => {
  let repo = '';
  const git = (...args: string[]) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' }).trim();
  const commit = (files: Record<string, string>): string => {
    for (const [file, text] of Object.entries(files)) {
      mkdirSync(dirname(join(repo, file)), { recursive: true });
      writeFileSync(join(repo, file), text);
    }
    git('add', '-A');
    git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '--no-verify', '-m', 'c');
    return git('rev-parse', 'HEAD');
  };
  const run = (prev: string, curr: string, ref?: string, extra: Record<string, string> = {}) => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const k of ['VERCEL_GIT_COMMIT_REF', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_GIT_COMMIT_MESSAGE', 'ATLAS_IGNORE_HOUR_UTC', 'ATLAS_DEPLOY_RUN_ACTIVE', 'ATLAS_DEPLOY_RUNS_JSON', 'VERCEL_GIT_COMMIT_SHA']) delete env[k];
    if (ref !== undefined) env.VERCEL_GIT_COMMIT_REF = ref;
    Object.assign(env, extra);
    return spawnSync('bash', [script, prev, curr], { cwd: repo, encoding: 'utf8', env }).status;
  };
  // Exit code for a commit that changes `files` on top of the current tip.
  const exitFor = (files: Record<string, string>) => {
    const prev = git('rev-parse', 'HEAD');
    return run(prev, commit(files));
  };

  beforeAll(() => {
    repo = mkdtempSync(join(tmpdir(), 'vercel-ignore-'));
    git('init', '-q');
    copyFileSync(script, join(repo, 'vercel-ignore-build.sh'));
    commit({
      '.vercelignore': 'pipeline/\nscripts/*\n!scripts/prerender-routes.ts\n',
      'README.md': 'a', 'src/a.ts': 'a', 'scripts/prerender-routes.ts': 'a', 'scripts/audit.ts': 'a',
    });
  }, 30_000);

  it('skips commits that only touch docs, the changelog, pipeline or unbuilt scripts', () => {
    expect(exitFor({ 'docs/data/X.md': 'b', 'CHANGELOG.md': 'b', 'README.md': 'b' })).toBe(0);
    expect(exitFor({ 'pipeline/process-core.ts': 'b', '.github/workflows/x.yml': 'b' })).toBe(0);
    expect(exitFor({ 'scripts/audit.ts': 'b', 'docs/x/data.json': 'b' })).toBe(0);
  });

  it('builds when site code, data, legal pages or build scripts change', () => {
    expect(exitFor({ 'src/a.ts': 'c' })).toBe(1);
    expect(exitFor({ 'shared/data/agency-pages.json': 'c' })).toBe(1);
    expect(exitFor({ 'public/data/index.json': 'c' })).toBe(1);
    expect(exitFor({ 'config/agencies/ttc.json': 'c' })).toBe(1);
    expect(exitFor({ 'docs/legal/TERMS.md': 'c' })).toBe(1);
    expect(exitFor({ 'package.json': 'c' })).toBe(1);
    // Re-included in .vercelignore, so the build uses it.
    expect(exitFor({ 'scripts/prerender-routes.ts': 'c' })).toBe(1);
  });

  it('builds when the previous deploy is missing or unknown', () => {
    const head = git('rev-parse', 'HEAD');
    expect(run('', head)).toBe(1);
    expect(run('0123456789abcdef0123456789abcdef01234567', head)).toBe(1);
  });

  it('skips every branch except main before looking at paths', () => {
    const prev = git('rev-parse', 'HEAD');
    const curr = commit({ 'src/a.ts': 'd' });
    expect(run(prev, curr, 'main')).toBe(1);
    expect(run(prev, curr, 'chore/some-helper-branch')).toBe(0);
    expect(run(prev, curr, 'beta')).toBe(0);
    // Unset (local use) still runs the path check.
    expect(run(prev, curr)).toBe(1);
    // main keeps the path check: a docs-only push is still skipped, an unknown previous deploy still builds.
    expect(run(curr, commit({ 'README.md': 'd' }), 'main')).toBe(0);
    expect(run('', curr, 'main')).toBe(1);
    expect(run('', curr, 'feat/x')).toBe(0);
  });

  // CIV-3248: atlas (transitatlas.fyi) and atlas-beta (beta/preview.transitatlas.fyi) build main once a day (the deploy
  // hooks' window), on a deploy-now run, or for a [deploy] commit; an unknown project keeps building on every site change.
  it('atlas and atlas-beta build main only in the daily window, on deploy-now or for a [deploy] commit', () => {
    const prev = git('rev-parse', 'HEAD');
    const curr = commit({ 'src/a.ts': 'e' });
    const atlas = (extra: Record<string, string>) => run(prev, curr, 'main', { VERCEL_PROJECT_PRODUCTION_URL: 'transitatlas.fyi', ATLAS_DEPLOY_RUN_ACTIVE: '0', ...extra });
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '15' })).toBe(0);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '09' })).toBe(0);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '10' })).toBe(1);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '11' })).toBe(1);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '12' })).toBe(0);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '15', ATLAS_DEPLOY_RUN_ACTIVE: '1' })).toBe(1);
    expect(atlas({ ATLAS_IGNORE_HOUR_UTC: '15', VERCEL_GIT_COMMIT_MESSAGE: 'Fix the stop card [deploy]' })).toBe(1);
    expect(run(prev, curr, 'main', { VERCEL_PROJECT_PRODUCTION_URL: 'www.transitatlas.fyi', ATLAS_DEPLOY_RUN_ACTIVE: '0', ATLAS_IGNORE_HOUR_UTC: '15' })).toBe(0);
    // In the window, a docs-only change is still skipped.
    expect(run(curr, commit({ 'README.md': 'e' }), 'main', { VERCEL_PROJECT_PRODUCTION_URL: 'transitatlas.fyi', ATLAS_IGNORE_HOUR_UTC: '10' })).toBe(0);
    // atlas-beta follows the same daily rule, under either of its addresses.
    for (const url of ['beta.transitatlas.fyi', 'preview.transitatlas.fyi']) {
      const beta = (extra: Record<string, string>) => run(prev, curr, 'main', { VERCEL_PROJECT_PRODUCTION_URL: url, ATLAS_DEPLOY_RUN_ACTIVE: '0', ...extra });
      expect(beta({ ATLAS_IGNORE_HOUR_UTC: '15' })).toBe(0);
      expect(beta({ ATLAS_IGNORE_HOUR_UTC: '10' })).toBe(1);
      expect(beta({ ATLAS_IGNORE_HOUR_UTC: '15', ATLAS_DEPLOY_RUN_ACTIVE: '1' })).toBe(1);
      expect(beta({ ATLAS_IGNORE_HOUR_UTC: '15', VERCEL_GIT_COMMIT_MESSAGE: 'Fix [deploy]' })).toBe(1);
    }
    // CIV-5857: during a deploy between mornings only its own commit builds; a later push waits. Other deploy runs as before.
    const running = (title: string, sha: string) => JSON.stringify({ total_count: 1, workflow_runs: [{ display_title: title, head_sha: sha }] }, null, 2);
    const during = (json: string) => run(prev, curr, 'main', { VERCEL_PROJECT_PRODUCTION_URL: 'transitatlas.fyi', ATLAS_IGNORE_HOUR_UTC: '17', VERCEL_GIT_COMMIT_SHA: curr, ATLAS_DEPLOY_RUNS_JSON: json });
    expect(during(running('Site: deploy between mornings', curr))).toBe(1);
    expect(during(running('Site: deploy between mornings', prev))).toBe(0);
    expect(during(running('Site: daily deploy', prev))).toBe(1);
    expect(during('{ "total_count": 0, "workflow_runs": [] }')).toBe(0);
    // An unknown project, and a run with no project URL, build as before.
    expect(run(prev, curr, 'main', { VERCEL_PROJECT_PRODUCTION_URL: 'other.example', ATLAS_IGNORE_HOUR_UTC: '15' })).toBe(1);
    expect(run(prev, curr, 'main', { ATLAS_IGNORE_HOUR_UTC: '15' })).toBe(1);
    // Bot and helper branches never build, in any project.
    expect(run(prev, curr, 'automation/agency-pages', { VERCEL_PROJECT_PRODUCTION_URL: 'transitatlas.fyi', ATLAS_IGNORE_HOUR_UTC: '10' })).toBe(0);
  });
});
