import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

/** CIV-7510: a map update rebuilds Studio's schedule-change and buses-needed files itself, and can never be held or stopped by them. */
interface Step { name?: string; id?: string; if?: string; run?: string; env?: Record<string, string>; 'continue-on-error'?: boolean; 'timeout-minutes'?: number }
const { steps, 'timeout-minutes': jobLimit } = (load(readFileSync('.github/workflows/refresh-feeds.yml', 'utf8')) as { jobs: { refresh: { steps: Step[]; 'timeout-minutes': number } } }).jobs.refresh;
const at = (id: string) => steps.findIndex(s => s.id === id);
const step = steps[at('studio-files')];

const KEEP_ONLY = join(process.cwd(), '.github/scripts/keep-only-paths.sh');

/**
 * Runs the step's script as GitHub does, in a repo of its own where the agency pages step has put the configs back, with stand-ins for
 * its two scripts. `config` is the agency config the build found.
 */
function run(build: number, upload: number, agencies = '', { snapshot = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'studio-step-'));
  try {
    const repo = join(dir, 'repo'), config = join(repo, 'config/agencies/hamilton.json');
    const must = (cmd: string, ...args: string[]) => {
      const r = spawnSync(cmd, args, { cwd: repo, encoding: 'utf8' });
      if (r.status !== 0) throw new Error(`${cmd} ${args.join(' ')}: ${r.stderr}`);
      return r.stdout.trim();
    };
    mkdirSync(join(repo, 'config/agencies'), { recursive: true });
    must('git', 'init', '-q');
    writeFileSync(config, 'old timetable');
    must('git', 'add', 'config');
    must('git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'core.hooksPath=/dev/null', 'commit', '-qm', 'start');
    writeFileSync(config, 'new timetable');
    must('git', 'add', 'config');
    const tree = must('git', 'write-tree');
    must('bash', KEEP_ONLY, 'shared/data/agency-pages.json');
    if (readFileSync(config, 'utf8') !== 'old timetable') throw new Error('the stand-in for the agency pages step left the new config');
    const bin = (name: string, body: string) => { writeFileSync(join(dir, name), `#!/bin/bash\n${body}\n`); chmodSync(join(dir, name), 0o755); };
    bin('timeout', 'while [[ $1 != nice ]]; do shift; done; exec "$@"');
    bin('nice', 'shift 2; exec "$@"');
    bin('npx', `echo "$*"; case "$*" in *studio-builds*) cp config/agencies/hamilton.json ../read; exit ${build};; *) exit ${upload};; esac`);
    const r = spawnSync('bash', ['-e', '-c', step.run!], { cwd: repo, env: { ...process.env, SNAPSHOT_TREE: snapshot ? tree : '', AGENCIES_INPUT: agencies, PATH: `${dir}:${process.env.PATH}` }, encoding: 'utf8' });
    return { code: r.status, ran: r.stdout.trim().split('\n'), config: existsSync(join(dir, 'read')) ? readFileSync(join(dir, 'read'), 'utf8') : null };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

describe('Studio files with each map update (CIV-7510)', () => {
  it('is off unless the repository variable is 1, and only after this run published', () => {
    expect(step.if).toContain("vars.STUDIO_FILES_EACH_UPDATE == '1'");
    expect(step.if).toContain("steps.publish.outcome == 'success'");
    expect(step.if).toContain("env.MODE == 'write'");
  });

  it('builds from the timetables just published, which the pull request steps had put back', () => {
    expect(step.env!.SNAPSHOT_TREE).toBe('${{ steps.snapshot.outputs.tree }}');
    expect(run(0, 0).config).toBe('new timetable');
    const none = run(0, 0, '', { snapshot: false });
    expect(none.code).not.toBe(0);
    expect(none.ran).toEqual(['']);
  });

  it("can't stop or hold the map: after the publish and both pull requests, with its own limit", () => {
    for (const id of ['publish', 'change-record', 'agency-pages-merge']) {
      expect(at(id), id).toBeGreaterThan(-1);
      expect(at('studio-files'), id).toBeGreaterThan(at(id));
    }
    expect(step['continue-on-error']).toBe(true);
    expect(step['timeout-minutes']).toBeLessThanOrEqual(jobLimit / 5);
  });

  it('sends only what this run built, and sends the finished cities when another failed', () => {
    const sent = ['tsx scripts/studio/studio-builds.ts --follow-map --out tmp/studio-update', 'tsx scripts/studio/studio-files-upload.ts --from tmp/studio-update'];
    expect(run(0, 0)).toMatchObject({ code: 0, ran: sent });
    expect(run(1, 0)).toMatchObject({ code: 1, ran: sent });
    expect(run(124, 0)).toMatchObject({ code: 124, ran: sent });
    expect(run(0, 1)).toMatchObject({ code: 1, ran: sent });
    expect(run(0, 0, 'ttc yrt').ran[0]).toBe(`${sent[0]} --only ttc yrt`);
  });

  it('a no-write run can only read, and keeps its private files off the public results', () => {
    const trial = steps.find(s => s.name === "Build Atlas Studio's files without storing them (no-write)")!;
    expect(trial.if).toContain("env.MODE == 'no-write'");
    expect(trial.env!.R2_ACCESS_KEY_ID).toContain('R2_RO_');
    expect(trial.run).not.toMatch(/upload|no-write\/|tmp\/studio\b/);
  });

  it('the full rebuild keeps the fixed pairs until the switch is on', () => {
    const line = readFileSync('.github/workflows/rebuild-release.yml', 'utf8').split('\n').find(l => l.includes('run: nice -n 10 npx tsx scripts/studio/studio-builds.ts'))!;
    expect(line).toContain("${{ vars.STUDIO_FILES_EACH_UPDATE == '1' && '--follow-map' || '' }}");
  });

  it('reads routes with the switches the full rebuild uses', () => {
    const rebuild = (load(readFileSync('.github/workflows/rebuild-release.yml', 'utf8')) as { jobs: Record<string, { steps?: Step[] }> }).jobs;
    const full = Object.values(rebuild).flatMap(j => j.steps ?? []).find(s => s.name === "Build Atlas Studio's buses-needed and schedule-change files")!;
    expect(step.env).toMatchObject(full.env!);
  });
});
