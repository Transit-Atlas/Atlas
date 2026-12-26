import { describe, expect, it } from 'vitest';
import { cardLinesFor, cardModelFor } from '../../mcp/atlasData/cardLines';
import type { ShapeProperties } from '../cardTypes';
import { TIME_PERIODS, type PeriodKey } from '../config';
import { noServiceInPeriodText } from '../noticeCopy';
import { routeCardNotices } from '../routeCardNotices';
import { departuresInPeriodClockHours } from '../routeRuns';
import routes from './fixtures/running-direction-6218.json';

/** CIV-6218 (#1883): a direction with a trip in the part of the day is on the card and never reads "No trips". Real weekday rows, release-mxp2f3yr. */
const rowsOf = (route: keyof typeof routes) => routes[route] as unknown as ShapeProperties[];
const plain = (s: string) => s.replace(/⁠/g, '').replace(/ /g, ' ');
const lines = (rows: ShapeProperties[], period: PeriodKey) => cardLinesFor({ rows } as never, period).map(d => d.lines.map(l => plain(`${l.label}: ${l.value}`)));
const inDirection = (rows: ShapeProperties[], dir: number) => rows.filter(r => Number(r.directionId ?? 0) === dir);

describe('a running direction stays on the route card', () => {
  it('King County 62 evening: the other way reads its own figure, not "No trips from 7–11 PM"', () => {
    expect(lines(rowsOf('kingcountymetro 62'), 'evening').flat()).toContain('to Sand Point East Green Lake: every 15 min until 9:34 PM, then every 30 min');
  });

  it('CTA X9 midday and TTC 99 PM peak: the way with a long break in it reads its trips and their hours', () => {
    expect(lines(rowsOf('cta X9'), 'midday').flat()).toEqual([
      'to Ashland & 95th Street Terminal: every 10 min until 11:24 AM', 'to Irving Park & Fremont: 11 trips from 9–10 AM and 1–3 PM']);
    expect(lines(rowsOf('ttc 99'), 'pmPeak').flat()).toEqual(['Arrow Rd: 8 trips from 3–4 PM and 5–7 PM', 'to Jane: every 14 min from 5:11 PM']);
  });

  it('OC Transpo 24 Saturday late: trips under another sign count in their direction, with no destination named', () => {
    const all = lines(rowsOf('octranspo 24 Saturday'), 'late').flat();
    expect(all.filter(l => l.endsWith(': 2 trips from 11 PM–1 AM'))).toHaveLength(1);
    expect(all.join()).not.toContain('St-Laurent');
    const rows = rowsOf('octranspo 24 Saturday');
    const model = cardModelFor({ rows } as never, 'late')!;
    const line = routeCardNotices({ directions: rows, model, period: 'late', maxHeadway: Infinity, selectedRouteOutOfFilter: false, hideFilterNotices: false, unevenEnabled: false, routeIsStale: false, expDateStr: '', listingEndedDate: '', listingEnded: false } as never).period;
    // CIV-6775: every row now gives its trips and hours, so the card doesn't say the hours again under them.
    expect(line?.text ?? '').toBe('');
  });

  it.each(Object.keys(routes) as Array<keyof typeof routes>)('%s: every direction with a trip has a row, in every part of the day', route => {
    const rows = rowsOf(route);
    for (const { key } of TIME_PERIODS) {
      const model = cardModelFor({ rows } as never, key);
      if (!model?.groups.length) continue;
      for (const dir of [0, 1]) {
        if (departuresInPeriodClockHours(inDirection(rows, dir) as never, key) === 0) continue;
        expect(model.groups.some(g => g.dirId === dir && g.hasVisibleRows && (g.rows.length > 0 || g.shared != null)), `${route} ${key} direction ${dir}`).toBe(true);
      }
    }
  });

  it('a direction with no trips in the part of the day still says so', () => {
    const none = (o: unknown) => (o && typeof o === 'object' ? { ...o, evening: null } : o);
    const rows = rowsOf('kingcountymetro 62').map(r => {
      if (Number(r.directionId) !== 0) return r;
      const main = r.stretchMeta!.main!;
      const day = (hours: Record<string, number> | undefined) => Object.fromEntries(Object.entries(hours ?? {}).filter(([h]) => Number(h) < 19));
      return { ...r, ...Object.fromEntries(Object.entries(r).filter(([k]) => /ByPeriod$|^stretchPeriod|^periodCoverage/.test(k)).map(([k, v]) => [k, none(v)])),
        departuresByHour: day(r.departuresByHour), headwayByHour: day(r.headwayByHour as never),
        stretchMeta: { ...r.stretchMeta, main: { ...main, period: none(main.period), edge: undefined, departuresByHour: day(main.departuresByHour) } } } as unknown as ShapeProperties;
    });
    const model = cardModelFor({ rows } as never, 'evening', { directionLabels: { 0: 'Northbound', 1: 'Southbound' } })!;
    const said = routeCardNotices({ directions: rows, model, period: 'evening', maxHeadway: Infinity, selectedRouteOutOfFilter: false, hideFilterNotices: false, nightView: false } as never).directions.map(n => plain(n.text ?? ''));
    expect(said).toEqual([plain(noServiceInPeriodText('7–11 PM'))]);
  });
});
