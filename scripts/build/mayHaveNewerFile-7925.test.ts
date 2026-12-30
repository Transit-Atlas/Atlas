import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import type { AgencyPageSummary } from '../../shared/agencyPages';
import { PARENT_AGENCIES } from '../../shared/parentAgencyList';
import { parentSummary } from '../../shared/parentSummary';
import { mayHaveNewerFile } from '../../shared/mayHaveNewerFile';
import { withMayHaveNewerFile } from './mayHaveNewerFile';

const dir = mkdtempSync(join(tmpdir(), 'newer-file-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const save = (slug: string, config: object) => { writeFileSync(join(dir, `${slug}.json`), JSON.stringify({ slug, ...config })); return { slug } as AgencyPageSummary; };

describe('newer schedule files our check has seen (CIV-7925)', () => {
  it('marks an agency whose newer file is held or was refused, and no other', () => {
    const agencies = [
      save('kcata', { lastFeedExpiry: '20270102', heldFeedStart: '20270103' }),
      save('timmins', { lastFeedExpiry: '20261231', refusedSince: '20261228' }),
      // Checked, nothing newer; and never checked.
      save('checked', { lastFeedExpiry: '20261231', lastFeedCheckAt: '20261228', expiredFeedCheckExpiry: '20261231', heldFeedStart: null }),
      save('unchecked', { lastFeedExpiry: '20261231' }),
      // One file whose two end dates differ (Benton): not a newer file.
      save('bts-or', { lastFeedExpiry: '20261231', lastPeekedExpiry: '20270101', expiredFeedCheckExpiry: '20270101' }),
    ];
    expect(withMayHaveNewerFile(agencies, dir).filter(a => a.mayHaveNewerFile).map(a => a.slug)).toEqual(['kcata', 'timmins']);
  });

  it('counts a newer file that has itself ended, and a last check that couldn’t read the file (CIV-7983)', () => {
    expect([{ replacedTimetableEnd: '20261220' }, { endedFileSeen: '20260918' }, { feedCheckProblem: 'download' }].map(mayHaveNewerFile)).toEqual([true, true, true]);
  });

  it('gives a parent agency’s page the mark of the member whose schedule ends first', () => {
    const parent = PARENT_AGENCIES[0];
    const member = (slug: string, validThrough: string, seen: boolean) =>
      ({ slug, name: slug, displayName: slug, routes: [], routeCount: 0, validThrough, ...(seen ? { mayHaveNewerFile: true } : {}) }) as unknown as AgencyPageSummary;
    const mark = (first: boolean, later: boolean) => parentSummary(parent, [member('a', '20270102', first), member('b', '20270401', later)]).mayHaveNewerFile;
    expect([mark(true, false), mark(false, true), mark(false, false)]).toEqual([true, undefined, undefined]);
  });
});
