import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { loadSafetyStop, modeInForce, parseSafetyStop, planRun, rebuildWarning, slugsToHold, type SafetyStop, type StopAgency } from '../refreshSafetyStop';

// CIV-6063: the weekly refresh's checked-in safety stop.
const stop = (mode: SafetyStop['mode'], hold = ['a', 'b', 'c']): SafetyStop => ({ mode, until: '2027-01-03', why: 'Holiday weeks.', hold });
const agencies: StopAgency[] = [
  { slug: 'a', ends: '20270301' },
  { slug: 'b', ends: '20270102' },
  { slug: 'c', ends: '20261220' },
  { slug: 'd', ends: '20261224' },
  { slug: 'e', ends: null },
];
const MONDAY = '2026-12-21';

/** A made-up checkout holding only the setting and these agencies, so neither the live hold list nor a new end date moves a test. */
function checkout(setting: SafetyStop): string {
  const root = mkdtempSync(join(tmpdir(), 'safety-stop-'));
  mkdirSync(join(root, 'config/agencies'), { recursive: true });
  writeFileSync(join(root, 'config/refresh-safety-stop.json'), JSON.stringify(setting));
  for (const a of agencies) writeFileSync(join(root, 'config/agencies', `${a.slug}.json`), JSON.stringify(a.ends == null ? { noFeedEnd: true } : { lastFeedExpiry: a.ends }));
  return root;
}

describe('the refresh safety stop (CIV-6063)', () => {
  it('off: a write run stays a write run', () => {
    expect(planRun(stop('off'), agencies, MONDAY, 'write').mode).toBe('write');
  });

  it('dry-run: the Monday run goes no-write and names every schedule that would run out, listed or not', () => {
    const plan = planRun(stop('dry-run'), agencies, MONDAY, 'write');
    expect(plan.mode).toBe('no-write');
    expect(plan.summary).toContain('Refresh safety stop: dry run');
    expect(plan.summary).toMatch(/2 of these schedules end on or before 2027-01-03[^\n]*\n\n- d: 2026-12-24\n- b: 2027-01-02/);
  });

  it('hold: still a write run; names who is held, whose schedule ends meanwhile, and who is past holding', () => {
    const plan = planRun(stop('hold'), agencies, MONDAY, 'write');
    expect(plan.mode).toBe('write');
    expect(plan.summary).toContain('2 agencies held');
    expect(plan.summary).toContain('Held: a, b');
    expect(plan.summary).toContain('- b: 2027-01-02');
    expect(plan.summary).toMatch(/not held, because the schedule has already ended:\*\*\n\n- c: 2026-12-20/);
    expect(plan.summary).not.toContain('- d:');
  });

  it('never turns a no-write run into a write one', () => {
    for (const mode of ['off', 'hold', 'dry-run'] as const) expect(planRun(stop(mode), agencies, MONDAY, 'no-write').mode).toBe('no-write');
  });

  it('applies through its last day and then says it no longer does', () => {
    expect(modeInForce(stop('hold'), '2027-01-03')).toBe('hold');
    expect(modeInForce(stop('hold'), '2027-01-04')).toBe('off');
    expect(planRun(stop('dry-run'), agencies, '2027-01-04', 'write')).toMatchObject({ mode: 'write', summary: expect.stringContaining('ended 2027-01-03') });
  });

  it('rehearses a setting only in a no-write run', () => {
    expect(planRun(stop('off'), agencies, MONDAY, 'no-write', 'hold').summary).toContain('rehearsed here; the setting itself is off');
    expect(() => planRun(stop('off'), agencies, MONDAY, 'write', 'hold')).toThrow(/only in a no-write run/);
    // A write run ignores a stray rehearsal setting in refresh.ts.
    const off = checkout(stop('off'));
    expect(slugsToHold(MONDAY, { SAFETY_STOP_REHEARSE: 'hold' }, off)).toEqual(new Set());
    expect(slugsToHold(MONDAY, { SAFETY_STOP_REHEARSE: 'hold', ATLAS_NO_WRITE: '1' }, off)).toEqual(new Set(['a', 'b']));
  });

  it('refresh.ts holds every listed agency but one whose schedule has already ended, until the last day', () => {
    const on = checkout(stop('hold', ['a', 'b', 'c', 'e']));
    expect(slugsToHold(MONDAY, {}, on)).toEqual(new Set(['a', 'b', 'e'])); // c ended the day before, so it is refreshed
    expect(slugsToHold('2027-01-03', {}, on)).toEqual(new Set(['a', 'e'])); // by then b has ended too
    expect(slugsToHold('2027-01-04', {}, on)).toEqual(new Set());
    expect(() => slugsToHold(MONDAY, {}, checkout(stop('dry-run')))).toThrow(/only a no-write run/);
  });

  it('refuses a setting it cannot read, so a typo stops the refresh', () => {
    const bad = (o: object) => () => parseSafetyStop(JSON.stringify({ ...stop('hold'), ...o }), slug => slug !== 'nope');
    expect(bad({ mode: 'on' })).toThrow(/mode must be/);
    expect(bad({ until: 'January 3' })).toThrow(/until must be a date/);
    expect(bad({ hold: [] })).toThrow(/no agency is listed/);
    expect(bad({ hold: ['a', 'nope'] })).toThrow(/not Atlas agencies: nope/);
  });

  it('a release rebuild is warned only while the stop is on', () => {
    expect(rebuildWarning(stop('off'), MONDAY)).toBeNull();
    expect(rebuildWarning(stop('hold'), '2027-01-04')).toBeNull();
    expect(rebuildWarning(stop('hold'), MONDAY)).toContain('this rebuild ignores it');
    expect(readFileSync(resolve('.github/workflows/rebuild-release.yml'), 'utf8')).toContain('run: node pipeline/refreshSafetyStop.ts --warn-rebuild');
  });

  it('the checked-in setting is readable', () => {
    expect(() => loadSafetyStop()).not.toThrow();
  });

  it('the workflow reads it before the refresh job, and refresh.ts skips held agencies before anything is downloaded', () => {
    const yml = readFileSync(resolve('.github/workflows/refresh-feeds.yml'), 'utf8');
    expect(yml).toContain('run: node pipeline/refreshSafetyStop.ts');
    expect(yml).toMatch(/\n {2}refresh:\n {4}needs: safety-stop\n/);
    const refresh = readFileSync(resolve('pipeline/refresh.ts'), 'utf8');
    expect(refresh.indexOf('onHold.has(agency.slug)')).toBeGreaterThan(0);
    expect(refresh.indexOf('onHold.has(agency.slug)')).toBeLessThan(refresh.indexOf('await refreshAgency('));
  });
});
