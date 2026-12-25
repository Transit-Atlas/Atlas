/** CIV-5840: the ready-to-merge board's rules, on made-up branches and runs (no git, gh or Linear). */
import { describe, expect, it } from 'vitest';
import { type AsMergeRun, batchLines, branchCiv, branchSummary, buildRow, parseLinearStatuses, parseTrialMerge, runVerdict } from '../ops/readyToMerge';

const MAIN = 'a'.repeat(40), OLD_MAIN = 'b'.repeat(40), TIP = 'c'.repeat(40);
const run = (over: Partial<AsMergeRun> = {}): AsMergeRun => ({ id: 1, url: 'https://x/runs/1', headSha: 'd'.repeat(40), conclusion: 'success', createdAt: '2026-12-14T10:00:00Z', ...over });
const trial = { main: MAIN, tip: TIP, branch: 'fix/civ-1-x', civ: 'CIV-1' };
const base = { branch: 'fix/civ-1-x', tip: TIP, subjectsOldestFirst: ['CIV-1: the map shows X', 'CIV-1: tidy'], localMain: MAIN };

describe('ready-to-merge (CIV-5840)', () => {
  it('reads a trial-merge commit: main, the tip and the branch it names', () => {
    expect(parseTrialMerge(`${MAIN} ${TIP}\nAs-merge check of fix/civ-1-x (CIV-1)`)).toEqual(trial);
    expect(parseTrialMerge(`${MAIN}\nCIV-1: an ordinary commit`)).toBeNull();
  });
  it('takes the verdict from the result file, not the run colour alone', () => {
    expect(runVerdict(run(), 'pass\n')).toBe('pass');
    expect(runVerdict(run(), 'fail typecheck')).toBe('fail');
    expect(runVerdict(run(), null)).toBe('fail');
    expect(runVerdict(run({ conclusion: 'failure' }), null)).toBe('fail');
    expect(runVerdict(run({ conclusion: '' }), null)).toBe('running');
  });
  it('names the CIV-ID and a one-line summary without the ID lead or a pipe', () => {
    expect(branchCiv('chore/monitor-prefix', ['CIV-5836: names'])).toBe('CIV-5836');
    expect(branchSummary(['Merge main into fix/x', 'CIV-5794 (2): Studio Live keeps | the filters'])).toBe('Studio Live keeps / the filters');
  });
  it('a PASS on current main is ready and goes in the batch', () => {
    const row = buildRow({ ...base, check: { run: run(), trial, verdict: 'pass' }, status: 'In Progress' });
    expect(row.ready).toBe(true);
    expect(batchLines([row])).toEqual(['fix/civ-1-x|CIV-1|the map shows X||']);
  });
  it('flags a PASS on an older main but still lists it', () => {
    const row = buildRow({ ...base, check: { run: run(), trial: { ...trial, main: OLD_MAIN }, verdict: 'pass' } });
    expect(row.ready).toBe(true);
    expect(row.note).toContain('older main');
  });
  it('holds Waiting on Ryan and blocked items, and leaves out FAIL, running and unchecked tips', () => {
    const pass = { run: run(), trial, verdict: 'pass' as const };
    expect(buildRow({ ...base, check: pass, status: 'Waiting on Ryan' }).ready).toBe(false);
    expect(buildRow({ ...base, check: pass, blocked: true }).ready).toBe(false);
    expect(buildRow({ ...base, check: { ...pass, verdict: 'fail' } }).ready).toBe(false);
    expect(buildRow({ ...base, check: { ...pass, verdict: 'running' } }).ready).toBe(false);
    expect(buildRow(base).verdict).toBe('none');
  });
  it('orders the batch by when each branch passed', () => {
    const a = buildRow({ ...base, branch: 'a/civ-2', check: { run: run({ createdAt: '2026-12-14T12:00:00Z' }), trial, verdict: 'pass' } });
    const b = buildRow({ ...base, branch: 'b/civ-3', check: { run: run({ createdAt: '2026-12-14T09:00:00Z' }), trial, verdict: 'pass' } });
    expect(batchLines([a, b]).map(l => l.split('|')[0])).toEqual(['b/civ-3', 'a/civ-2']);
  });
});

describe('ready-to-merge holds every PASS when Linear was not read (CIV-6661)', () => {
  const pass = { run: run(), trial, verdict: 'pass' as const };
  const item = (id: string, state: string) => ({ identifier: id, state: { name: state }, inverseRelations: { nodes: [] } });
  it('reads nothing from a failed, errored or empty reply, so no empty map passes for "nothing held"', () => {
    expect(parseLinearStatuses(false, { data: { i0: item('CIV-1', 'Todo') } })).toBeNull();
    expect(parseLinearStatuses(true, { errors: [{ message: 'Authentication required' }], data: null })).toBeNull();
    expect(parseLinearStatuses(true, { errors: [{ message: 'rate limited' }] })).toBeNull();
    expect(parseLinearStatuses(true, { data: { i0: null } })).toBeNull();
    expect(parseLinearStatuses(true, null)).toBeNull();
    expect(parseLinearStatuses(true, { data: { i0: item('CIV-1', 'Waiting on Ryan'), i1: null } })?.get('CIV-1')).toEqual({ status: 'Waiting on Ryan', blocked: false });
  });
  it('a PASS whose status is unknown is held, out of the batch, and says why', () => {
    const row = buildRow({ ...base, check: pass, linearUnread: true });
    expect(row.ready).toBe(false);
    expect(row.note).toMatch(/Linear not read/);
    expect(batchLines([row])).toEqual([]);
    expect(buildRow({ ...base, check: pass, status: 'In Progress' }).ready).toBe(true);
  });
});
