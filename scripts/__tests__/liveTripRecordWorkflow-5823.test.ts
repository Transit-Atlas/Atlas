/**
 * CIV-5823: live-trip-record.yml records every recorder agency's trips but the TTC's, in a public repository: it names no
 * agency, uploads nothing, and gives the write keys only to a write run from main.
 */
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';
import { tripRecordAgencies } from '../live/live-trip-record';
import { RECORDER_SLUGS } from '../../shared/liveAccess';
import { LIVE_TRIP_RECORD_ON_HOLD } from '../../shared/rules/live';

const workflow = readFileSync('.github/workflows/live-trip-record.yml', 'utf8');
const code = workflow.replace(/^\s*#.*$/gm, '');
const all = readFileSync('scripts/live/live-trip-record-all.sh', 'utf8');
const one = readFileSync('scripts/live/live-trip-record.sh', 'utf8');

describe('the daily trip record for the other agencies (CIV-5823)', () => {
  it('covers every recorder agency Live analyses except the TTC, from the shared lists', () => {
    const list = tripRecordAgencies();
    expect(list).not.toContain('ttc');
    expect(list.length).toBeGreaterThan(0);
    for (const s of list) expect(RECORDER_SLUGS).toContain(s);
    expect(code).toContain('scripts/live/live-trip-record.ts agencies');
    for (const s of LIVE_TRIP_RECORD_ON_HOLD) { expect(RECORDER_SLUGS).toContain(s); expect(list).not.toContain(s); }
  });

  it('tells the build which days were read, in this job and the report refresh', () => {
    expect(one).toContain('--fetch "$REVIEW/fetch.json"');
    expect(readFileSync('.github/workflows/live-report-refresh.yml', 'utf8')).toContain('--out "$LIVE_DATA/trips-out" --fetch "$LIVE_DATA/review/fetch.json"');
  });

  it('names no agency, uploads no artifact, and logs no per-agency name', () => {
    for (const s of RECORDER_SLUGS) expect(code, s).not.toMatch(new RegExp(`\\b${s}\\b`));
    expect(code).not.toContain('upload-artifact');
    expect(all).toContain('label="agency $((i + 1))/${#LIST[@]}"');
    expect(one).toContain('> "$REVIEW/$name.log" 2>&1');
  });

  it('has the write keys only on a write run from main, and never puts an input into a command', () => {
    expect(code).toMatch(/R2_ACCESS_KEY_ID: \$\{\{ github\.ref == 'refs\/heads\/main' && \(inputs\.scheduled \|\| inputs\.mode == 'write'\) && secrets\.R2_ACCESS_KEY_ID \|\| secrets\.R2_RO_ACCESS_KEY_ID \}\}/);
    expect(code.match(/secrets\.R2_ACCESS_KEY_ID/g)).toHaveLength(1);
    for (const block of code.split(/\n\s+run: /).slice(1)) expect(block.split(/\n\s+- name:/)[0]).not.toContain('${{ inputs.');
  });

  it('is started daily by the Cloudflare cron, as a write run, and has no schedule line', () => {
    expect(workflow).not.toMatch(/^\s+schedule:/m);
    expect(TIMED_JOBS.find(j => j.workflow === 'live-trip-record.yml')).toMatchObject({ inputs: { mode: 'write', scheduled: 'true' } });
  });

  it('a backfill reads every kept day through the same fetch the report uses, and the through window ends on its date', () => {
    expect(one).toContain('live-fetch-archive.ts "${FETCH[@]}"');
    expect(one).toContain('--through "$THROUGH"');
    expect(all).toContain('live-trip-record.ts windows');
    expect(all).toContain('windows already saved in full, not read again');
    expect(readFileSync('scripts/live/live-gtfs-for-window.ts', 'utf8')).toContain('windowServiceDates(days, nowFor(args)');
  });

  /** Runs live-trip-record-all.sh as a backfill of three windows whose exit codes are given ('saved': every day of it is saved), newest first. */
  const backfill = (codes: readonly (number | 'saved')[]) => {
    const dir = mkdtempSync(join(tmpdir(), 'trip-record-'));
    try {
      mkdirSync(join(dir, 'scripts/live'), { recursive: true });
      copyFileSync('scripts/live/live-trip-record-all.sh', join(dir, 'scripts/live/live-trip-record-all.sh'));
      writeFileSync(join(dir, 'scripts/live/live-trip-record.sh'), 'case "$THROUGH" in w1) exit ' + `${codes[0]};; w2) exit ${codes[1]};; *) exit ${codes[2]};; esac\n`);
      writeFileSync(join(dir, 'npx'), `#!/bin/bash\nprintf "${codes.map((c, i) => `w${i + 1} ${c === 'saved' ? c : 56}\\n`).join('')}"\n`);
      chmodSync(join(dir, 'npx'), 0o755);
      return spawnSync('bash', [join(dir, 'scripts/live/live-trip-record-all.sh')], { env: { PATH: `${dir}:${process.env.PATH}`, AGENCIES: 'one', BACKFILL: '1', LIVE_DATA: join(dir, 'data') } as unknown as NodeJS.ProcessEnv }).status;
    } finally { rmSync(dir, { recursive: true, force: true }); }
  };

  it('a backfill fails when any window fails, not only the newest, but not for a window before the first recording', () => {
    expect(backfill([0, 0, 0])).toBe(0);
    expect(backfill([0, 0, 3])).toBe(0);
    expect(backfill([0, 1, 3])).toBe(1);
    expect(backfill([0, 0, 1])).toBe(1);
    expect(backfill([1, 0, 0])).toBe(1);
    expect(backfill([3, 3, 3])).toBe(1);
    // The newest week is saved already: what is left can all be from before the first recording.
    expect(backfill(['saved', 3, 3])).toBe(0);
    expect(backfill(['saved', 1, 3])).toBe(1);
    expect(backfill(['saved', 'saved', 'saved'])).toBe(0);
  });

  it('a backfill fails for a week with no recordings when an older week is saved or read (CIV-7302)', () => {
    expect(backfill([3, 'saved', 3])).toBe(1);
    expect(backfill([3, 0, 0])).toBe(1);
    expect(backfill([0, 3, 'saved'])).toBe(1);
  });
});
