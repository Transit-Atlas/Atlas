import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { agencyLines, notInTilesLine } from '../pmtilesCoverage';
import { planRun, type SafetyStop } from '../refreshSafetyStop';

// CIV-7853: GitHub's logs are public, so a hidden agency is only counted in them.
const shown = { slug: 'shown-one', name: 'Shown One' }, hidden = { slug: 'made-up-hidden', name: 'Made Up Hidden', shows: 'mac' as const };
const noHidden = (text: string) => expect(text).not.toMatch(/made[ -]up[ -]hidden/i);

describe('public logs count hidden agencies and never name them (CIV-7853)', () => {
  it('the map build: one line for the agencies it leaves out', () => {
    const line = notInTilesLine([hidden, shown]);
    expect(line).toContain(': shown-one, 1 not on the public site.');
    noHidden(line);
  });

  it('the map coverage check: its lists', () => {
    expect(agencyLines([hidden, shown])).toEqual(['  - shown-one (Shown One)', '  - 1 not on the public site']);
    expect(agencyLines([shown])).toEqual(['  - shown-one (Shown One)']);
  });

  it('the safety stop: who is held, whose schedule ends, and who is past holding', () => {
    const stop: SafetyStop = { mode: 'hold', until: '2027-01-03', why: 'Holiday weeks.', hold: ['shown-one', 'made-up-hidden', 'made-up-hidden-ended'] };
    const { summary } = planRun(stop, [
      { slug: 'shown-one', ends: '20270102' }, { slug: 'made-up-hidden', ends: '20270102', hidden: true }, { slug: 'made-up-hidden-ended', ends: '20261201', hidden: true },
    ], '2026-12-21', 'write');
    expect(summary).toContain('2 agencies held');
    expect(summary).toContain('Held: shown-one, 1 not on the public site');
    expect(summary).toContain('- shown-one: 2027-01-02\n- 1 not on the public site');
    expect(summary).toMatch(/already ended:\*\*\n\n- 1 not on the public site/);
    noHidden(summary);
  });

  it('the safety stop still runs in plain node, before any install', () => {
    const root = resolve(import.meta.dirname, '../..');
    expect(execFileSync('node', ['pipeline/refreshSafetyStop.ts'], { cwd: root, encoding: 'utf8', env: { PATH: process.env.PATH ?? '' } })).toContain('Refresh safety stop');
  });

  it('each log line goes through the shared counting', () => {
    const read = (file: string) => readFileSync(resolve(import.meta.dirname, '../..', file), 'utf8');
    expect(read('pipeline/build-pmtiles.ts')).toContain('console.log(notInTilesLine(skipped))');
    expect(read('pipeline/verify-pmtiles-coverage.ts')).not.toMatch(/- \$\{a\.slug\}/);
    expect(read('scripts/feeds/backfill-cities.ts')).toContain('publicNames(failed, isPublic)');
    expect(read('pipeline/refresh.ts')).toMatch(/if \(agencyShowsPublicly\(agency\)\) console\.log\([^\n]*held by the refresh safety stop/);
  });
});
