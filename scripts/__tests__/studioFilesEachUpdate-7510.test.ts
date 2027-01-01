import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/** CIV-7510: a map update has Studio's schedule-change and buses-needed files rebuilt, in a run of its own that nothing waits for. */
interface Step { name?: string; id?: string; if?: string; uses?: string; run?: string; with?: Record<string, string>; env?: Record<string, string>; 'continue-on-error'?: boolean }
interface Job { if?: string; needs?: unknown; steps: Step[] }
const read = (file: string) => readFileSync(`.github/workflows/${file}`, 'utf8');
const jobs = (file: string) => (load(read(file)) as { jobs: Record<string, Job> }).jobs;
const refresh = jobs('refresh-feeds.yml').refresh.steps;
const at = (id: string) => refresh.findIndex(s => s.id === id);
const files = jobs('studio-files-update.yml')['studio-files'];
const part = (id: string) => files.steps.find(s => s.id === id)!;

/** A folder with stand-in commands on the path, to run a step's script as GitHub does. */
function inFolder<T>(commands: Record<string, string>, use: (dir: string, run: (script: string, env?: Record<string, string>, cwd?: string) => { code: number | null; out: string }) => T): T {
  const dir = mkdtempSync(join(tmpdir(), 'studio-step-'));
  try {
    mkdirSync(join(dir, 'bin'));
    for (const [name, body] of Object.entries(commands)) { writeFileSync(join(dir, 'bin', name), `#!/bin/bash\n${body}\n`); chmodSync(join(dir, 'bin', name), 0o755); }
    return use(dir, (script, env = {}, cwd = dir) => {
      const r = spawnSync('bash', ['-e', '-c', script], { cwd, env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, RUNNER_TEMP: dir, ...env }, encoding: 'utf8' });
      return { code: r.status, out: r.stdout.trim() };
    });
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('the map update hands over (refresh-feeds.yml)', () => {
  const keep = refresh[at('studio-records')], upload = refresh[at('studio-records-upload')], start = refresh[at('studio-files')];

  it('only with the switch on, and only after this run published', () => {
    expect(keep.if).toContain("vars.STUDIO_FILES_EACH_UPDATE == '1'");
    expect(keep.if).toContain("steps.publish.outcome == 'success'");
    expect(keep.if).toContain("env.MODE == 'write'");
    expect(upload.if).toContain("steps.studio-records.outcome == 'success'");
    expect(start.if).toContain("steps.studio-records-upload.outcome == 'success'");
  });

  it('builds nothing itself, so neither the check that the data went live nor the next data run waits for it', () => {
    expect(read('refresh-feeds.yml')).not.toMatch(/studio-builds\.ts|studio-files-upload\.ts/);
    for (const id of ['publish', 'change-record', 'agency-pages-merge']) {
      expect(at(id), id).toBeGreaterThan(-1);
      expect(at('studio-records'), id).toBeGreaterThan(at(id));
    }
    for (const s of [keep, upload, start]) expect(s['continue-on-error'], s.name).toBe(true);
  });

  it('keeps the records of the timetables just published, which the pull request steps had put back', () => {
    const keepOnly = join(process.cwd(), '.github/scripts/keep-only-paths.sh');
    inFolder({}, (dir, run) => {
      const repo = join(dir, 'repo'), config = join(repo, 'config/agencies/hamilton.json');
      const must = (script: string) => { const r = run(script, {}, repo); expect(r.code, script).toBe(0); return r.out; };
      mkdirSync(join(repo, 'config/agencies'), { recursive: true });
      writeFileSync(config, 'old timetable');
      must('git init -q; git add config; git -c user.name=t -c user.email=t@example.com -c core.hooksPath=/dev/null commit -qm start');
      writeFileSync(config, 'new timetable');
      const tree = must('git add config; git write-tree');
      must(`bash '${keepOnly}' shared/data/agency-pages.json`);
      expect(readFileSync(config, 'utf8')).toBe('old timetable');
      expect(run(keep.run!, { SNAPSHOT_TREE: tree }, repo).code).toBe(0);
      expect(readdirSync(join(dir, 'studio-records'))).toEqual(['hamilton.json']);
      expect(readFileSync(join(dir, 'studio-records/hamilton.json'), 'utf8')).toBe('new timetable');
      expect(run(keep.run!, { SNAPSHOT_TREE: '' }, repo).code).not.toBe(0);
    });
    expect(keep.env!.SNAPSHOT_TREE).toBe('${{ steps.snapshot.outputs.tree }}');
  });

  it('starts the rebuild with this run, its agencies and its date', () => {
    inFolder({ gh: 'printf "%s|" "$@"' }, (_dir, run) => {
      const { out } = run(start.run!, { GITHUB_REPOSITORY: 'o/r', GITHUB_RUN_ID: '77', AGENCIES_INPUT: 'ttc yrt', ATLAS_RUN_AT: '2027-01-04T10:00:00Z' });
      expect(out).toBe('workflow|run|studio-files-update.yml|--repo|o/r|--ref|main|-f|mode=write|-f|run=77|-f|agencies=ttc yrt|-f|run_at=2027-01-04T10:00:00Z|');
    });
  });
});

describe('the rebuild (studio-files-update.yml)', () => {
  it('builds from the records of the run that started it, and stops without them', () => {
    const order = files.steps.map(s => s.id ?? s.uses?.split('@')[0] ?? s.run);
    const records = part('records');
    expect(records.with!.name.replace('inputs.run', 'github.run_id')).toBe(refresh[at('studio-records-upload')].with!.name);
    expect(records.with).toMatchObject({ path: 'config/agencies', 'run-id': '${{ inputs.run }}' });
    expect(refresh[at('studio-records-upload')].with!.path).toBe('${{ runner.temp }}/studio-records');
    // After the checkout, which would put main's back, and before npm ci, which makes the agency lists from them.
    expect(order.indexOf('records')).toBeGreaterThan(order.indexOf('actions/checkout'));
    expect(order.indexOf('records')).toBeLessThan(order.indexOf('npm ci'));
    expect(part('build').if).toBe("${{ inputs.run == '' || steps.records.outcome == 'success' }}");
  });

  it('stores files only from main with the switch on; everything else is a dry run', () => {
    expect(files.if).toBe("${{ inputs.mode == 'dry-run' || (github.ref == 'refs/heads/main' && vars.STUDIO_FILES_EACH_UPDATE == '1') }}");
    expect(part('store').if).toContain("inputs.mode == 'write'");
  });

  it('builds with read-only keys, and keeps the private files out of anything public', () => {
    const withWriteKeys = files.steps.filter(s => Object.values(s.env ?? {}).some(v => v.includes('secrets.R2_ACCESS_KEY_ID')));
    expect(withWriteKeys.map(s => s.id)).toEqual(['store']);
    expect(part('build').env!.R2_ACCESS_KEY_ID).toContain('R2_RO_');
    expect(files.steps.some(s => s.uses?.includes('upload-artifact') || s.uses?.includes('cache'))).toBe(false);
  });

  it('builds the cities asked for on the date asked for, and a wrong date stops it', () => {
    const commands = { timeout: 'while [[ $1 != npx ]]; do shift; done; exec "$@"', npx: 'echo "$ATLAS_RUN_AT $*"' };
    inFolder(commands, (dir, run) => {
      const build = (env: Record<string, string>) => run(part('build').run!, { ATLAS_RUN_AT: '', RUN_AT: '', AGENCIES_INPUT: '', ...env });
      const line = `tsx scripts/studio/studio-builds.ts --follow-map --out ${dir}/studio-files`;
      expect(build({}).out).toBe(line);
      expect(build({ AGENCIES_INPUT: 'ttc yrt', RUN_AT: '2027-01-04T10:00:00Z' }).out).toBe(`2027-01-04T10:00:00Z ${line} --only ttc yrt`);
      expect(build({ RUN_AT: 'tomorrow' }).code).not.toBe(0);
      expect(existsSync(join(dir, 'studio-files'))).toBe(true);
    });
  });

  it('sends the finished cities when another failed, and says when anything did', () => {
    expect(part('store').if).toContain('!cancelled()');
    expect(part('store').if).toContain("steps.build.outcome != 'skipped'");
    const teller = files.steps.find(s => s.run?.includes('tell-quiet-failures.ts'))!;
    expect(files.steps.at(-1)).toMatchObject({ run: 'exit 1', if: expect.stringContaining('steps.build.outcome') });
    const told = teller.env!.STEPS.trim().split('\n').map(l => /^\$\{\{ steps\.([\w-]+)\.outcome \}\} (.+)$/.exec(l.trim())!.slice(1));
    expect(told).toEqual(['records', 'build', 'store'].map(id => [id, part(id).name]));
  });

  it('reads routes with the switches the full rebuild uses, and that one follows the map only with the switch on', () => {
    const full = Object.values(jobs('rebuild-release.yml')).flatMap(j => j.steps ?? []).find(s => s.name === "Build Atlas Studio's buses-needed and schedule-change files")!;
    const { R2_ACCESS_KEY_ID: _id, R2_SECRET_ACCESS_KEY: _secret, ...settings } = full.env!;
    expect(part('build').env).toMatchObject(settings);
    expect(full.run).toContain("${{ vars.STUDIO_FILES_EACH_UPDATE == '1' && '--follow-map' || '' }}");
  });
});
