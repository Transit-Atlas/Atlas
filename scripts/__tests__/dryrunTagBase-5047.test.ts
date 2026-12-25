import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// CIV-5047 (#1550): run 48670028766's tag named base=8c36b75de, but the plan fell back silently to the merge-base with
// GitHub's main (60c5d43a7), so the stop-card compare counted another change's effect. The base line resolves (short
// shas too), any lookup or resolve failure stops the run, and the compare refuses a base that isn't the tag's.
type Step = { id?: string; name?: string; run?: string; env?: Record<string, string> };
const wf = load(readFileSync('.github/workflows/dryrun-tag.yml', 'utf8')) as { jobs: Record<string, { outputs?: Record<string, string>; steps: Step[] }> };
const plan = wf.jobs.plan.steps.find(s => s.id === 'refs')!.run!;
const compare = Object.values(wf.jobs).flatMap(j => j.steps ?? []).find(s => s.name === 'Compare the change with its base')!;
const resolveFn = plan.slice(plan.indexOf('resolve() {'), plan.indexOf('\n  }', plan.indexOf('resolve() {')) + 4);
const resolve = (message: string) => {
  try { return { ok: true, out: execFileSync('bash', ['-c', `${resolveFn}\nresolve base`], { env: { ...process.env, message }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }; }
  catch { return { ok: false, out: '' }; }
};

describe('dry-run tag base (CIV-5047)', () => {
  const head = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  it('resolves a short or full base sha to the full commit', () => {
    expect(resolve(`base=${head.slice(0, 9)}`)).toEqual({ ok: true, out: head });
    expect(resolve(`note\nbase=${head}\nfeed_base=${head.slice(0, 7)}`)).toEqual({ ok: true, out: head });
  });
  it('reads no base when the message has no base line, and fails on one that names no commit', () => {
    expect(resolve('just a note')).toEqual({ ok: true, out: '' });
    expect(resolve('base=deadbeef1').ok).toBe(false);
  });
  it('never swallows a failed tag lookup', () => {
    expect(plan).not.toMatch(/gh api[^\n]*2>\/dev\/null/);
    expect(plan).toContain('exit 1');
  });
  it("the run's summary and the compare report name the other items the change carries (CIV-7099)", () => {
    expect(plan).toContain('scripts/ops/carried-items.sh "$base" "$change"');
    expect(wf.jobs.plan.outputs?.carries).toContain('steps.refs.outputs.carries');
    expect(compare.env?.CARRIES).toContain('needs.plan.outputs.carries');
    expect(compare.run).toContain('--header="$CARRIES"');
  });
  it('the compare stops when the plan built a base other than the tag\'s', () => {
    expect(wf.jobs.plan.outputs?.tag_base).toBeTruthy();
    expect(compare.env?.TAG_BASE).toContain('tag_base');
    expect(compare.run).toMatch(/"\$TAG_BASE" != "\$BASE"/);
    expect(compare.run).toMatch(/rev-parse HEAD\)" = "\$BASE"/);
  });
});

describe('dry-run tag run date (CIV-6050)', () => {
  const fn = plan.slice(plan.indexOf('run_at_of() {'), plan.indexOf('\n  }', plan.indexOf('run_at_of() {')) + 4);
  const runAt = (message: string) => {
    try { return { ok: true, out: execFileSync('bash', ['-c', `${fn}\nrun_at_of`], { env: { ...process.env, message }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }; }
    catch { return { ok: false, out: '' }; }
  };
  it('reads the tag\'s run date, and falls back to now without one', () => {
    expect(runAt('base=abc1234\nrun_at=2026-12-21T06:00:00Z')).toEqual({ ok: true, out: '2026-12-21T06:00:00Z' });
    expect(runAt('base=abc1234')).toEqual({ ok: true, out: '' });
    expect(plan).toContain('run_at="${run_at_named:-$(date -u +%Y-%m-%dT%H:%M:%SZ)}"');
  });
  it('stops on a run date that is not a real UTC time', () => {
    for (const bad of ['2026-12-21', '2026-12-21T06:00:00', '2026-02-30T06:00:00Z', '2026-13-01T06:00:00Z', 'monday', '', '2026-12-21T06:00:00Z; echo x']) expect(runAt(`run_at=${bad}`).ok, bad).toBe(false);
  });
});

describe('a feed that changes on purpose (CIV-7462)', () => {
  const fn = plan.slice(plan.indexOf('feed_changes_of() {'), plan.indexOf('\n  }', plan.indexOf('feed_changes_of() {')) + 4);
  const feeds = (message: string) => {
    try { return { ok: true, out: execFileSync('bash', ['-c', `${fn}\nfeed_changes_of`], { env: { ...process.env, message }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim() }; }
    catch { return { ok: false, out: '' }; }
  };
  it('is read from the tag, one per line, and none are named without one', () => {
    expect(feeds('base=abc1234\nfeed_change=wmata--supplemental-1\nfeed_change= la-metro ')).toEqual({ ok: true, out: 'wmata--supplemental-1,la-metro' });
    expect(feeds('base=abc1234\nfeed_base=abc1234')).toEqual({ ok: true, out: '' });
  });
  it('is read with spaces before it too, so an indented line is never skipped without a word', () => {
    expect(feeds('base=abc1234\n  feed_change=wmata--supplemental-1')).toEqual({ ok: true, out: 'wmata--supplemental-1' });
  });
  it('stops the run when a line is not a feed\'s name', () => {
    for (const bad of ['', 'wmata, septa', 'wmata--supplemental-0', 'WMATA', 'wmata; echo x', '--allow-timetable-mismatch', '$(id)']) expect(feeds(`feed_change=${bad}`).ok, bad).toBe(false);
  });
  it('reaches the comparison, which never allows every mismatch', () => {
    expect(wf.jobs.plan.outputs?.feed_change).toBe('${{ steps.refs.outputs.feed_change }}');
    expect(plan).toContain('echo "feed_change=$feed_change"');
    expect(compare.env?.FEED_CHANGE).toBe('${{ needs.plan.outputs.feed_change }}');
    expect(compare.run).toContain('${FEED_CHANGE:+--feed-change="$FEED_CHANGE"}');
    expect(compare.run).not.toContain('--allow-timetable-mismatch');
  });
});

// CIV-7067: GitHub gives us 20 runners; five dry runs (10 of them, for over an hour) held up main's own checks on Dec 23, 2026.
describe('dry runs leave runners for main (CIV-7067)', () => {
  const build = wf.jobs.build as unknown as { concurrency?: { group: string; queue?: string; 'cancel-in-progress'?: boolean } };
  // A stand-in gh: the runs list, then each run's unfinished job names. GH_FAIL makes every call fail.
  const pick = (run: number, busy: Record<string, string[]>, env: Record<string, string> = {}) => {
    const bin = mkdtempSync(join(tmpdir(), 'dry-line-'));
    const cases = Object.entries(busy).map(([id, names]) => `*/runs/${id.split(' ')[0]}/jobs*) printf '%s\\n' ${names.map(n => `'${n}'`).join(' ')} ;;`);
    writeFileSync(join(bin, 'gh'), ['#!/usr/bin/env bash', '[ -z "${GH_FAIL:-}" ] || exit 1', 'case "$2" in', ...cases, `*/dryrun-tag.yml/runs*) printf '%s\\n' ${Object.keys(busy).map(k => `'${k}'`).join(' ')} ;;`, 'esac', ''].join('\n'), { mode: 0o755 });
    return execFileSync('bash', ['scripts/ops/dry-run-line.sh'], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GITHUB_RUN_NUMBER: String(run), GITHUB_RUN_ID: '99', ...env }, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  };
  const both = (line: number) => [`build line ${line} (change) / dry-run`, `build line ${line} (base) / dry-run`];
  it('takes the shortest line, and with none shorter the one its number gives (CIV-7191)', () => {
    expect([1, 2, 3].map(n => pick(n, {}))).toEqual(['slot=2', 'slot=3', 'slot=1']);
    expect(pick(1, { '11 7': both(2), '12 8': both(3) })).toBe('slot=1');
    expect(pick(1, { '11 7': both(2), '12 8': both(3), '13 9': both(1), '14 10': both(2) })).toBe('slot=3');
    expect(pick(1, { '11 7': [both(2)[0]], '12 8': both(3), '13 9': both(1) })).toBe('slot=2');
    expect(pick(1, { '99 1': both(2) })).toBe('slot=2');
  });
  it('reads an older run, whose jobs name no line, by its number, and goes by number alone when GitHub cannot be asked', () => {
    expect(pick(1, { '11 7': ['build (change) / dry-run', 'build (base) / dry-run'] })).toBe('slot=3');
    expect(pick(1, { '11 7': both(2) }, { GH_FAIL: '1' })).toBe('slot=2');
  });
  it('builds three at a time, each side in its own place, and none replaces one that is waiting', () => {
    expect(plan).toContain('bash scripts/ops/dry-run-line.sh >> "$GITHUB_OUTPUT"');
    expect((wf.jobs.build as unknown as { name: string }).name).toBe('build line ${{ needs.plan.outputs.slot }} (${{ matrix.side }})');
    expect(wf.jobs.plan.outputs?.slot).toBe('${{ steps.refs.outputs.slot }}');
    expect(build.concurrency).toEqual({ group: 'dryrun-build-${{ needs.plan.outputs.slot }}-${{ matrix.side }}', queue: 'max' });
  });
});
