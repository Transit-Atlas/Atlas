import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { afterEach, describe, expect, it } from 'vitest';
import { analyseArchivedAgency, LiveBuildFailed, LiveNotRecordedYet } from '../live/liveArchiveAnalysis';

// CIV-5256: GRT and MiWay, added 2026-12-12, failed the next morning's Studio build with no archived positions yet. An
// agency with nothing recorded in the window reads "not enough recording yet", not a failed build.
describe('a just-added agency (CIV-5256)', () => {
  const dirs: string[] = [];
  afterEach(() => { for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true }); });
  const work = () => { const d = mkdtempSync(join(tmpdir(), 'live-5256-')); dirs.push(d); return d; };

  it('with no archived positions is not recorded yet, never a failed build', () => {
    const w = work();
    let thrown: unknown;
    try { analyseArchivedAgency('newagency', { work: w, days: 15, run: () => true }); } catch (e) { thrown = e; }
    expect(thrown).toBeInstanceOf(LiveNotRecordedYet);
    expect(thrown).not.toBeInstanceOf(LiveBuildFailed);
  });

  it('with positions goes on to the timetables (a failure there is still a failed build)', () => {
    const w = work();
    const run = (script: string, args: string[]) => {
      if (script.includes('live-fetch-archive')) { const out = args[args.indexOf('--out') + 1]; mkdirSync(out, { recursive: true }); writeFileSync(join(out, '201-2026-12-13.jsonl'), '{}\n'); return true; }
      return false;
    };
    expect(() => analyseArchivedAgency('newagency', { work: w, days: 15, run })).toThrow(LiveBuildFailed);
  });
});
