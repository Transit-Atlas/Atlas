import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { DIVERSION_LINE, LIVE_DIVERSIONS, activeDiversion, diversionWhat, gapsOnlyV3, heldRouteLine, qualityFail, type LiveV3 } from '../liveDashboard';

// CIV-3470: a service change the timetable doesn't show (509's streetcars replaced by buses east of Spadina) holds a
// route's delays while its report covers those days. The dated list lives in one place: LIVE_DIVERSIONS.

const [KEY, DIV] = Object.entries(LIVE_DIVERSIONS)[0];
const dayBefore = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const dayAfter = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
const shown = (dates: string[]) => ({
  schema: 3, window: { days: dates.length, dates, requestedDays: dates.length },
  swaps: { rate: 0.002, reassigned: 2, dropped: 4 }, leftOut: { kept: 65, noTimetableTrip: 35, excluded: 0, excludedLabel: null },
  adherence: { timepoints: { all: { overall: { n: 3298 } } } }, stops: [{ stopId: 's' }], buildup: [], bands: {}, bunching: [{ directionId: 0, bands: {} }],
}) as unknown as LiveV3;

describe('a route the timetable no longer describes (CIV-3470)', () => {
  it('holds the route while any day of its report falls in the diversion, and only then', () => {
    expect(activeDiversion(shown([dayBefore(DIV.from), DIV.from]), KEY)).toBe(DIV);
    expect(activeDiversion(shown([DIV.to, dayAfter(DIV.to)]), KEY)).toBe(DIV);
    expect(activeDiversion(shown([dayBefore(DIV.from)]), KEY)).toBeNull();
    expect(activeDiversion(shown([dayAfter(DIV.to)]), KEY)).toBeNull();
    expect(activeDiversion(shown([DIV.from]), 'ttc::501')).toBeNull();
  });

  it('shows no figures, gaps included, and says why in the held line', () => {
    const v3 = shown([DIV.from]);
    expect(qualityFail(v3, KEY)?.kind).toBe('diversion');
    expect(heldRouteLine(v3, KEY)).toBe(DIVERSION_LINE);
    expect(qualityFail(v3, KEY)?.fact).toContain(`${diversionWhat(DIV)} until `);
    const g = gapsOnlyV3(v3, KEY);
    expect([g.stops, g.adherence.timepoints.all.overall.n, g.bunching]).toEqual([[], 0, []]);
  });

  it('each entry is a real date range on a route key', () => {
    for (const [key, d] of Object.entries(LIVE_DIVERSIONS)) {
      expect(key).toMatch(/^[a-z0-9-]+::[A-Za-z0-9]+$/);
      expect(d.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(d.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(d.from <= d.to).toBe(true);
    }
  });
});

// Guard: the dates and wording of a diversion are typed once, in LIVE_DIVERSIONS. No other source file repeats them.
describe('the Service change explainer (CIV-3478)', () => {
  const NAME = 'Toronto Transit Commission';
  it('reads Ryan\'s three paragraphs word for word for the 509 (2026-11-30)', async () => {
    const { serviceChangeLead, serviceChangeP2, serviceChangeP3After, EXPLAINER_PIECES, EXPLAINER_LAYOUT } = await import('../noticeCopy');
    const d = LIVE_DIVERSIONS['ttc::509'];
    expect(serviceChangeLead(d)).toBe('We can\u2019t compare this week with last week while buses replace streetcars on this route.');
    expect(serviceChangeP2(d, NAME)).toBe('The Toronto Transit Commission is replacing streetcars with buses on the 509 Harbourfront between Spadina Avenue and Union Station until December 19, 2026.');
    expect(EXPLAINER_LAYOUT['service-change']).toEqual({ p2: [], p3: 'WEEKLY_FIGURES_NEED_SCHEDULE' });
    expect(`${EXPLAINER_PIECES.WEEKLY_FIGURES_NEED_SCHEDULE.text} ${serviceChangeP3After(d)}`).toBe('We match each vehicle to a trip in the schedule. Because the replacement buses aren\u2019t included in the schedule, we\u2019re unable to match them to their scheduled departures. We\u2019ll bring the comparison back when the change ends.');
  });
  it('fills every part from the stored entry, so another replacement reads right with no new wording', async () => {
    const { serviceChangeLead, serviceChangeP2, serviceChangeP3After } = await import('../noticeCopy');
    const { longDate } = await import('../dateText');
    const other = { ...DIV, to: '2027-01-09', route: '1', routeName: 'Yonge-University', replacement: 'shuttle buses', vehicles: 'subway trains', stretchStart: 'Union', stretchEnd: 'St Clair' };
    expect(serviceChangeLead(other)).toBe('We can\u2019t compare this week with last week while shuttle buses replace subway trains on this route.');
    expect(serviceChangeP2(other, 'Somewhere Transit')).toBe(`The Somewhere Transit is replacing subway trains with shuttle buses on the 1 Yonge-University between Union and St Clair until ${longDate('2027-01-09')}.`);
    expect(serviceChangeP3After(other)).toContain('Because the replacement shuttle buses aren\u2019t included in the schedule,');
  });
});

describe('diversions guard (CIV-3470)', () => {
  const root = join(__dirname, '../..');
  const walk = (dir: string): string[] => readdirSync(dir).flatMap(n => {
    const p = join(dir, n);
    if (n === 'node_modules' || n === '__tests__' || n.startsWith('.')) return [];
    return statSync(p).isDirectory() ? walk(p) : /\.(ts|tsx)$/.test(n) ? [p] : [];
  });
  it('no source outside shared/liveDashboard.ts types a diversion\'s wording or its date range', () => {
    const files = ['shared', 'src', 'mcp', 'scripts', 'local-api', 'api', 'workers'].flatMap(d => walk(join(root, d)))
      .filter(f => relative(root, f) !== join('shared', 'liveDashboard.ts'));
    const copies = files.filter(f => {
      const src = readFileSync(f, 'utf8');
      return Object.values(LIVE_DIVERSIONS).some(d => (src.includes(`between ${d.stretchStart} and ${d.stretchEnd}`)) || (src.includes(d.from) && src.includes(d.to)));
    }).map(f => relative(root, f));
    expect(copies).toEqual([]);
  });
});
