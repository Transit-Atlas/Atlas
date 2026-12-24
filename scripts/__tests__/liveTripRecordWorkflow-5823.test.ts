/**
 * CIV-5823: live-trip-record.yml records every recorder agency's trips but the TTC's, in a public repository: it names no
 * agency, uploads nothing, and gives the write keys only to a write run from main.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { TIMED_JOBS } from '../../workers/daily-deploy-cron/src/timedJobs';
import { tripRecordAgencies } from '../live/live-trip-record';
import { RECORDER_SLUGS } from '../../shared/liveAccess';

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
    expect(readFileSync('scripts/live/live-gtfs-for-window.ts', 'utf8')).toContain('windowServiceDates(days, nowFor(args)');
  });
});
