/** CIV-7507: the daily deploy goes on, and says so in its log, when the archive can't be read or the table can't be made; the answers then say Atlas can't tell. */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { beforeEach, describe, expect, it } from 'vitest';
import { makeServiceDates, readDates, writeServiceDates, type Archive } from './serviceDatesFile';
import { splitPaths } from '../shared/mcpSplitStore';
import { dateServiceOf, type ServiceDateTable } from '../shared/serviceDates';

let out = '', routes = '', log: string[] = [];
const put = (file: string, value: unknown) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, JSON.stringify(value)); };
beforeEach(() => {
  const dir = mkdtempSync(join(tmpdir(), 'dates-')); out = join(dir, 'out'); routes = join(dir, 'routes'); log = [];
  put(join(out, splitPaths.timetableIndex('kingston')), { referenceDate: '20261223', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: 'Sunday' } });
  put(join(routes, 'kingston.json'), { builtFrom: { feed: 'abc' } });
});
const archive = (more: Partial<Archive>): Archive => ({ read: async () => null, list: async () => [], ...more });
const make = (a: Archive, earlier: () => Promise<ServiceDateTable | null> = async () => null) => makeServiceDates(out, routes, ['kingston'], earlier, { archive: a, log: l => log.push(l) });
const table = () => JSON.parse(readFileSync(join(out, splitPaths.serviceDates), 'utf8')) as ServiceDateTable;

describe('the table of what each date runs', () => {
  it('reads each day type\'s date from the week and weekday the index names', () =>
    expect(readDates({ referenceDate: '20261223', days: { Weekday: 'Monday', Saturday: 'Saturday', Sunday: null } })).toEqual({ Weekday: '20261221', Saturday: '20261226' }));

  it('an archive that can\'t be read: logged, not thrown, and the agency can\'t be told', async () => {
    const said = await make(archive({ read: async () => { throw new Error('no answer'); }, list: async () => { throw new Error('no answer'); } }));
    expect(said).toMatchObject({ agencies: 0, without: { kingston: 'failed: no answer' } });
    expect(log.join('\n')).toContain('::warning::Service dates: 1 agencies have none, failed: no answer: kingston');
    expect(dateServiceOf(table(), 'kingston', '20261225').kind).toBe('unknown');
  });

  it('a timetable the archive no longer has: the same', async () => {
    expect((await make(archive({})))?.without).toEqual({ kingston: 'the timetable it was built from is not in the archive' });
  });

  it('the whole table failing: logged, no file, and nothing thrown', async () => {
    expect(await make(archive({}), async () => { throw new Error('no pointer'); })).toBeNull();
    expect(log).toEqual(['::warning::Service dates: not made (no pointer).']);
    expect(existsSync(join(out, splitPaths.serviceDates))).toBe(false);
    expect(dateServiceOf(null, 'kingston', '20261225').kind).toBe('unknown');
  });

  it('an archive that never answers is given up on, so the upload still runs', async () => {
    const said = await writeServiceDates(out, routes, ['kingston'], null, archive({ list: () => new Promise(() => {}) }), '20261225', 20);
    expect(said.without).toEqual({ kingston: 'the time allowed ran out' });
  });

  it('a new release keeps an unchanged agency\'s dates without reading the archive', async () => {
    const entry = { madeFrom: 'abc 20261221 20261226 20261227', routes: [], patterns: [null], dates: [0] };
    const said = await make(archive({ list: async () => { throw new Error('read'); } }), async () => ({ from: '20261225', days: 1, agencies: { kingston: entry } }));
    expect(said).toMatchObject({ agencies: 1, kept: 1, archiveReads: 0, without: {} });
    expect(table().agencies.kingston).toEqual(entry);
  });
});
