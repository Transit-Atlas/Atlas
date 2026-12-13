import { describe, expect, it } from 'vitest';
import { exceptionProblems, exceptionsOfAgency, renderExceptionsDoc, type Baseline } from '../audit/agencyExceptions';

// CIV-4176: one generated list of every agency and route fix, with a guard that new fixes record reason, link and date.
const rename = { stopId: '1', from: 'A St', to: 'A Street' };
const agency = (extra: Record<string, unknown>) => ({ slug: 'demo', officialName: 'Demo', ...extra });
const run = (configs: Array<Record<string, unknown>>, baseline: Baseline = { config: [], code: [] }, more: Partial<Parameters<typeof exceptionProblems>[0]> = {}) =>
  exceptionProblems({ configs, scan: new Map(), code: [], listFiles: new Set(), baseline, ...more });

describe('exceptionsOfAgency', () => {
  it('reads reason, link and date from the entry, else from exceptionNotes for the setting', () => {
    const [own] = exceptionsOfAgency(agency({ modeOverrides: [{ routeShortName: '201', routeType: 0, mode: 100, reason: 'Light rail (#12)', date: '2026-12-05' }] }));
    expect(own).toMatchObject({ kind: 'modeOverrides', reason: 'Light rail (#12)', link: '#12', date: '2026-12-05' });
    const [noted] = exceptionsOfAgency(agency({ stopRenames: [rename], exceptionNotes: { stopRenames: { reason: 'Typos', issue: 'CIV-1', date: '2026-12-05' } } }));
    expect(noted).toMatchObject({ reason: 'Typos', link: 'CIV-1', date: '2026-12-05' });
  });

  it('keeps an entry id when its reason, link and date are added, so completing a baseline entry only shrinks the baseline', () => {
    const [before] = exceptionsOfAgency(agency({ stopRenames: [rename] }));
    const [after] = exceptionsOfAgency(agency({ stopRenames: [{ ...rename, reason: 'Typo', issue: '#1', date: '2026-12-05' }] }));
    expect(after.id).toBe(before.id);
  });

  it('reads a hidden agency from its hiddenReason or internal note, and skips settings set to false', () => {
    const [hidden] = exceptionsOfAgency(agency({ shows: 'mac', internalNote: 'CIV-3723 (2026-12-01): data terms being checked.' }));
    expect(hidden).toMatchObject({ id: 'demo/shows', link: 'CIV-3723', date: '2026-12-01' });
    expect(exceptionsOfAgency(agency({ shows: 'public' }))).toEqual([]);
  });
});

describe('exceptionProblems', () => {
  it('fails a new fix without reason, link and date, and passes it once recorded or in the baseline', () => {
    const bare = agency({ stopRenames: [rename] });
    const [{ id }] = exceptionsOfAgency(bare);
    expect(run([bare])).toEqual([expect.stringContaining(`without reason, link and date: ${id}`)]);
    expect(run([bare], { config: [id], code: [] })).toEqual([]);
    expect(run([agency({ stopRenames: [{ ...rename, reason: 'Typo', issue: '#1', date: '2026-12-05' }] })])).toEqual([]);
  });

  it('only lets the baseline shrink: an entry that no longer needs it is reported', () => {
    expect(run([agency({})], { config: ['demo/stopRenames/gone'], code: [] })).toEqual([expect.stringContaining('baseline entry no longer needed')]);
  });

  it('fails a config key that is neither a fix setting nor a known non-fix key', () => {
    expect(run([agency({ brandNewFix: true })])).toEqual([expect.stringContaining('demo: brandNewFix')]);
  });

  it('fails code that names an agency unless it is a listed fix with reason, link and date, or a file that lists agencies', () => {
    const scan = new Map([['shared/x.ts', ['demo']]]);
    expect(run([], undefined, { scan })).toEqual([expect.stringContaining('code names agency "demo" in shared/x.ts')]);
    expect(run([], undefined, { scan, listFiles: new Set(['shared/x.ts']) })).toEqual([]);
    const fix = { file: 'shared/x.ts', agency: 'demo', what: 'w', reason: 'r', link: '#1', date: '2026-12-05' };
    expect(run([], undefined, { scan, code: [fix] })).toEqual([]);
    expect(run([], undefined, { scan, code: [{ ...fix, date: null }] })).toEqual([expect.stringContaining('code exception without reason, link and date: shared/x.ts|demo')]);
  });
});

describe('renderExceptionsDoc', () => {
  it('lists each setting with its counts and each entry with agency, reason, link and date', () => {
    const doc = renderExceptionsDoc(exceptionsOfAgency(agency({ excludeRouteShortNames: ['X1'], exceptionNotes: { excludeRouteShortNames: { reason: 'Not public | staff', issue: '#9', date: '2026-12-05' } } })), []);
    expect(doc).toContain('| Routes left out | `excludeRouteShortNames` | 1 | 1 | 1 | 1 | 1 |');
    expect(doc).toContain('| demo | X1 | Not public \\| staff | #9 | 2026-12-05 |');
  });
});
