import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// CIV-7610: a data run sends no release file to Cloudflare until everything that can fail before the upload has passed.
const root = join(import.meta.dirname, '../..');
const read = (p: string) => readFileSync(join(root, p), 'utf8');
const RUNS = [
  { file: 'refresh-feeds.yml', upload: 'Upload the release (not public yet)', publish: 'Publish verified data release', build: ['Refresh agency feeds', 'Rebuild PMTiles vector tiles', 'Rebuild history config', 'Build the Atlas Studio MCP files'] },
  { file: 'rebuild-release.yml', upload: 'Upload the PMTiles release (not public yet)', publish: 'Publish the verified data release', build: ['Reprocess every agency', 'Build the PMTiles release', 'Rebuild history config', 'Build the Atlas Studio MCP files'] },
];

describe.each(RUNS)('$file', ({ file, upload, publish, build }) => {
  const yml = read(`.github/workflows/${file}`);
  const steps = yml.slice(file === 'rebuild-release.yml' ? yml.indexOf('\n  publish:\n') : 0).split(/\n {6}- (?=name: |uses: |run: |if: )/);
  const named = (name: string) => { const i = steps.findIndex(s => s.startsWith(`name: ${name}\n`)); expect(i, name).toBeGreaterThan(0); return i; };

  it('builds and checks everything, then uploads, then publishes', () => {
    const order = [...build, upload, 'Upload the Atlas Studio MCP files', publish].map(named);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    for (const s of steps.slice(0, named(upload))) {
      if (/build-pmtiles -- /.test(s)) expect(s).toContain('--build-only');
      if (/releaseMcpFiles\.ts/.test(s)) expect(s).toContain('--build-only');
    }
  });

  it('stops when a build or an upload fails', () => {
    for (const name of [...build.slice(1), upload, 'Upload the Atlas Studio MCP files', publish]) expect(steps[named(name)], name).not.toMatch(/^ +continue-on-error:/m);
  });

  it('finishes a broken upload once by itself, then keeps the files for publish-built-release', () => {
    for (const name of [upload, 'Upload the Atlas Studio MCP files']) expect(steps[named(name)].match(/--upload-built/g), name).toHaveLength(2);
    const unfinished = file === 'refresh-feeds.yml' ? "steps.upload-mcp.outcome != 'success'" : "(steps.upload-mcp.outcome != 'success' || steps.upload-files.outcome != 'success')";
    expect(steps[named("Keep the built release when its upload didn't finish")]).toContain(`if: \${{ always() && steps.upload.outcome != '' && steps.upload.outcome != 'skipped' && ${unfinished} }}`);
    // Two tries and the wait between them fit in the step's own limit, so a hang in the first leaves time for the second.
    for (const name of [upload, 'Upload the Atlas Studio MCP files']) {
      expect(steps[named(name)].match(/timeout -k 30s 18m np/g), name).toHaveLength(2);
      expect(steps[named(name)], name).toContain('timeout-minutes: 40\n');
    }
  });

  it('refuses a rerun that would send every file again, and asks the daily limit before anything is written', () => {
    expect(named('Stop a rerun of a run that already uploaded its release')).toBeLessThan(named(build[0]));
    expect(named('Check no release went out today')).toBeLessThan(named(build[0]));
    expect(read('.github/scripts/refuse-uploaded-rerun.sh')).toContain(`"${upload}"`);
  });
});

it("a rebuild's own agency files go up after the release, and a run that stops before that saves them", () => {
  type Step = { id?: string; name?: string; run?: string; if?: string };
  const wf = load(read('.github/workflows/rebuild-release.yml')) as { on: { workflow_dispatch: { inputs: { start_at: { options: string[] } } } }; jobs: { publish: { steps: Step[] } } };
  const steps = wf.jobs.publish.steps, at = (name: string) => { const i = steps.findIndex(s => s.name === name); expect(i, name).toBeGreaterThan(0); return i; };
  const send = at("Upload the run's agency files");
  expect(steps[at('Reprocess every agency')].run).toContain('--write --hold-uploads --run-prefix');
  expect(send).toBeGreaterThan(at('Upload the Atlas Studio MCP files'));
  expect(send).toBeLessThan(at('Publish the verified data release'));
  expect(steps[at('Pack the agency files of a run that stopped before its upload')].if).toContain("always() && inputs.start_at == 'reprocess' && steps.reprocess-check.outcome == 'success' && steps.reprocess-check.outputs.fatal == '' && (steps.upload.outcome == '' || steps.upload.outcome == 'skipped')");
  // Nothing on the way there may send an agency file.
  for (const s of steps.slice(0, send)) expect(s.run ?? '', s.name).not.toMatch(/--write (?!--hold-uploads)|stage-run-artifacts\.ts(?!.*--check)/);
  // A run that failed after building its tiles starts again from them, not from History.
  expect(wf.on.workflow_dispatch.inputs.start_at.options).toEqual(['reprocess', 'pmtiles', 'publish', 'promote']);
});

it('publish-built-release checks the uploaded tiles before it publishes, since a refresh that failed that check is finished there', () => {
  const yml = read('.github/workflows/publish-built-release.yml');
  const at = ['name: Finish the upload', 'run: npm run verify-pmtiles-coverage', "name: Check a rebuild's own agency files are all up", 'name: Publish the built release'].map(s => yml.indexOf(s));
  expect(at.every(i => i > 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  // CIV-7794: every file is up before the first check, so a release its checks refuse is complete and stops holding new full runs.
  const upload = yml.slice(at[0], at[1]);
  for (const sent of ['build-pmtiles -- --upload-built', 'mcp/releaseMcpFiles.ts --upload-built', 'stage-run-artifacts.ts --run-prefix']) expect(upload).toContain(sent);
});

describe("publish-built-release copies a rebuild's agency files to top-level itself", () => {
  type Step = { id?: string; name?: string; run?: string; if?: string };
  const steps = (load(read('.github/workflows/publish-built-release.yml')) as { jobs: { publish: { steps: Step[] } } }).jobs.publish.steps;
  const promote = steps.find(s => s.id === 'promote')!;
  /** Runs the step's script with a stand-in npx: the listing answers `staged`, and each script run is noted. */
  const copy = (sourcePrefix: string | undefined, staged = true, fails = '') => {
    const dir = mkdtempSync(join(tmpdir(), 'promote-'));
    try {
      // The publish before it has deleted tmp/atlas-release-manifest.json, so only the copy beside the built files is there.
      mkdirSync(join(dir, 'built'));
      writeFileSync(join(dir, 'built/manifest.json'), JSON.stringify({ releaseId: 'release-abc', sourcePrefix }));
      writeFileSync(join(dir, 'npx'), `#!/bin/bash\n[ "$2" = -e ] && exit ${staged ? 0 : 1}\necho "RAN \${*:2}"\n[ "$2" != "${fails}" ]\n`);
      chmodSync(join(dir, 'npx'), 0o755);
      const r = spawnSync('bash', ['-e', '-c', promote.run!], { cwd: dir, encoding: 'utf8', env: { ...process.env, RUNNER_TEMP: dir, PATH: `${dir}:${process.env.PATH}` } });
      return { code: r.status, ran: r.stdout.split('\n').filter(l => l.startsWith('RAN ')) };
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it("copies a rebuild's files, then the night service summary, and does nothing for a refresh", () => {
    expect(copy('atlas/runs/123')).toEqual({ code: 0, ran: ['RAN pipeline/promote-run-artifacts.ts --run-prefix atlas/runs/123', 'RAN pipeline/build-night-service.ts'] });
    expect(copy(undefined)).toEqual({ code: 0, ran: [] });
  });

  it('sends nothing for a release older than the live one, and goes on for a newer one or the live one itself', () => {
    const live = steps.find(s => s.id === 'live')!;
    const see = (mine: string, now: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'live-'));
      try {
        // Only reading the live pointer is stood in for; the comparison is the real one.
        writeFileSync(join(dir, 'npx'), `#!/bin/bash\ncase "$3" in *r2Get*) echo ${now} ;; *) exec "${join(root, 'node_modules/.bin/tsx')}" "\${@:2}" ;; esac\n`);
        chmodSync(join(dir, 'npx'), 0o755);
        const r = spawnSync('bash', ['-e', '-c', live.run!], { cwd: root, encoding: 'utf8', env: { ...process.env, RELEASE_ID: mine, GITHUB_OUTPUT: join(dir, 'out'), PATH: `${dir}:${process.env.PATH}` } });
        return { code: r.status, said: r.stdout.trim() };
      } finally { rmSync(dir, { recursive: true, force: true }); }
    };
    expect(see('release-my4kxt54', 'release-my4molp7')).toMatchObject({ code: 1, said: expect.stringContaining('Nothing was sent') });
    expect(see('release-my4molp7', 'release-my4kxt54')).toEqual({ code: 0, said: '' });
    expect(see('release-my4molp7', 'release-my4molp7')).toEqual({ code: 0, said: 'release-my4molp7 is already live.' });
  });

  it('fails when nothing is staged or the copy breaks off', () => {
    expect(copy('atlas/runs/123', false)).toEqual({ code: 1, ran: [] });
    expect(copy('atlas/runs/123', true, 'pipeline/promote-run-artifacts.ts')).toMatchObject({ code: 1, ran: [expect.any(String)] });
  });

  it('only after the publish, and a failed copy turns the run red and can be done again alone', () => {
    const at = (name: string) => { const i = steps.findIndex(s => s.name === name); expect(i, name).toBeGreaterThan(0); return i; };
    expect(at('Publish the built release')).toBeLessThan(steps.indexOf(promote));
    expect(promote.if).toBeUndefined();
    const last = steps[at('Fail when the change record or agency pages merge failed')];
    expect(last.if).toContain("steps.promote.outcome == 'failure'");
    for (const name of ['Check the run whose upload broke off', 'Download the built release', 'Finish the upload', 'Verify PMTiles coverage', 'Publish the built release', 'Record what this release changed', 'Move the agency page files onto main', 'Open agency pages pull request']) {
      expect(steps[at(name)].if, name).toContain("steps.live.outputs.already != 'true'");
    }
    expect(at('See whether this release is already live')).toBeLessThan(at('Check the run whose upload broke off'));
  });
});

it("Monday's refresh goes even when the bucket can't be listed", () => {
  const env = { ...process.env, R2_ACCOUNT_ID: '', R2_ACCESS_KEY_ID: '', R2_SECRET_ACCESS_KEY: '', R2_BUCKET_NAME: '', GITHUB_ACTIONS: 'true' };
  const r = spawnSync('npx', ['tsx', 'scripts/ops/release-day-limit.ts', '--weekly-refresh'], { cwd: root, encoding: 'utf8', env });
  expect(r.status, r.stderr).toBe(0);
});

describe("the daily limit in refresh-feeds.yml", () => {
  const yml = read('.github/workflows/refresh-feeds.yml');
  const step = yml.slice(yml.indexOf('- name: Check no release went out today'));
  const script = step.slice(step.indexOf('run: |\n') + 7, step.indexOf('\n\n')).replace(/^ {10}/gm, '');
  /** What the step passes to the limit, for these inputs and whoever started the run. */
  const passes = (env: Record<string, string>) => execFileSync('bash', ['-c', `npm() { echo "$*"; }\n${script}`], { encoding: 'utf8', env: { ...process.env, AGENCIES_INPUT: '', WRONG_SERVICE: '', ...env } }).trim();
  const plain = 'run release-day-limit --';

  it('lets only the weekly refresh our own job starts go every time', () => {
    expect(passes({ STARTED_BY: 'github-actions[bot]' })).toBe(`${plain} --weekly-refresh`);
    expect(passes({ STARTED_BY: 'someone' })).toBe(`${plain} --full-run --unfinished-rebuild`);
    expect(passes({ STARTED_BY: 'someone', WRONG_SERVICE: 'CIV-7604' })).toBe(`${plain} --full-run --unfinished-rebuild --wrong-service CIV-7604`);
    // The daily feed check starts its refreshes with the same token, and names agencies.
    expect(passes({ STARTED_BY: 'github-actions[bot]', AGENCIES_INPUT: 'ttc yrt' })).toBe(plain);
    expect(step).toContain('STARTED_BY: ${{ github.actor }}');
    expect(read('.github/workflows/refresh-monday.yml')).toContain('GH_TOKEN: ${{ github.token }}');
  });

  it("makes the daily check wait when today's release is out", () => {
    expect(read('.github/workflows/daily-feed-check.yml')).toMatch(/- name: Refresh only the newer agencies\n +if: .* && steps\.limit\.outputs\.held != 'true' && /);
  });

  it("makes the daily check wait for a rebuild's broken upload, but not a refresh's (CIV-7793)", () => {
    const yml = read('.github/workflows/daily-feed-check.yml');
    const step = yml.slice(yml.indexOf('- name: Check no release went out today'), yml.indexOf('- name: Refresh only the newer agencies'));
    expect(step).toContain('run: npm run release-day-limit -- --report --unfinished-rebuild');
    // It asks GitHub for the saved files, which needs a token.
    expect(step).toContain('GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}');
    // So does a full refresh a person starts; a new rebuild makes the lost one again, so it goes.
    expect(read('.github/workflows/refresh-feeds.yml')).toContain('args+=(--full-run --unfinished-rebuild)');
    expect(read('.github/workflows/rebuild-release.yml')).not.toContain('--unfinished-rebuild');
  });
});

describe('refuse-uploaded-rerun.sh', () => {
  /** Runs it with a stand-in `gh` that answers what its --jq would: how many upload steps ran in that try. */
  const rerun = (uploads: string) => {
    const bin = mkdtempSync(join(tmpdir(), 'rerun-'));
    try {
      writeFileSync(join(bin, 'gh'), `#!/bin/bash\ncase "$2" in */attempts/1/jobs*) echo ${uploads} ;; *) echo 0 ;; esac\n`);
      chmodSync(join(bin, 'gh'), 0o755);
      const r = spawnSync('bash', [join(root, '.github/scripts/refuse-uploaded-rerun.sh')], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '7', GITHUB_RUN_ATTEMPT: '3' } });
      return { code: r.status, out: r.stdout + r.stderr };
    } finally { rmSync(bin, { recursive: true, force: true }); }
  };
  it('stops when an earlier try uploaded, and passes when none did', () => {
    expect(rerun('1')).toMatchObject({ code: 1, out: expect.stringContaining('upload_run_id=7') });
    expect(rerun('0').code).toBe(0);
  });
  it('is valid bash', () => { execFileSync('bash', ['-n', join(root, '.github/scripts/refuse-uploaded-rerun.sh')]); });
});

// CIV-7815: both publish a release from the older commit that built it, with today's publish script put on top. That script needs the
// list's reader, and an older commit's clean-up would delete a release the list lacks.
it.each(['publish-built-release.yml', 'publish-pending-release.yml'])('%s publishes with today\'s clean-up and the list it deletes by', file => {
  const line = read(`.github/workflows/${file}`).split('\n').find(l => l.includes('"$FIX_SHA" --'))!;
  for (const f of ['pipeline/publish-data-release.ts', 'pipeline/pruneReleases.ts', 'pipeline/releasePrune.ts', 'pipeline/searchPrune.ts', 'shared/releaseHistory.ts', 'shared/count-reads.mjs']) expect(`${line} `).toContain(` ${f} `);
});
