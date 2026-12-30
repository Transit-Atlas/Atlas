// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { act, render } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { StopCard } from '../../panels/StopCard';
import { stopCardDataProps, useStopCardData } from '../useStopCardData';
import { loadStopCardCode, ROUTE_LIST_ROW, STOP_CARD_PERIODS, stopCardRows, type StopCardCode } from '../../../../../scripts/audit/stopCardDiffs';
import { DAY_TYPES, type DayType } from '../../../../../shared/rules/days';
import type { AgencyStopEdges } from '../../../../../shared/stopEdges';
import type { TimePeriod } from '../../../../../shared/cardTypes';

// CIV-7684: the dry-run compare reads a stop card with the page's own code. Each stop here is drawn as the page draws it and
// its text held against the compare's lines, word for word. The stops are the faults the compare had when it chose stops,
// routes and platforms by itself. Cut from dry run 51854509351; ABQ Ride's from CIV-6400.
interface Cut { slug: string; stop: string; features: GeoJSON.Feature[]; stopEdges: AgencyStopEdges }
const cuts = JSON.parse(gunzipSync(readFileSync(join(process.cwd(), 'scripts/__tests__/fixtures/stop-cards-7684.json.gz'))).toString()) as Cut[];
const cut = (slug: string) => cuts.find(c => c.slug === slug)!;
const edges = vi.hoisted(() => ({ file: null as unknown }));
vi.mock('../../../../lib/agencyGeo', () => ({ fetchAgencyStopEdges: () => Promise.resolve(edges.file) }));

const no = () => undefined;
const squash = (text: string) => text.replace(/[\s\u2060\u00a0]+/g, '');

/** The card's text at one stop, as the page draws it. Nearby routes are left out: the compare reads the stop's own lines. */
async function drawn({ slug, stop, features, stopEdges }: Cut, code: StopCardCode) {
  edges.file = stopEdges;
  const own = structuredClone(features);
  code.normalize(own as never);
  for (const f of own) f.properties = { ...f.properties, agencySlug: slug };
  const layers = { [slug]: { type: 'FeatureCollection' as const, features: own } };
  function Page({ day, period }: { day: DayType; period: TimePeriod }) {
    const data = useStopCardData({ layers, selectedStop: `${slug}::${stop}`, currentDay: day, period, agencies: [], stopAgencyFilter: null });
    return data.currentStop && <StopCard currentStop={data.currentStop} setSelectedStop={no} setSelectedRoute={no} setStopAgencyFilter={no} period={period} day={day} {...stopCardDataProps(data)} nearbyConnections={[]} />;
  }
  const page = render(<Page day="Weekday" period="midday" />);
  await act(async () => { await Promise.resolve(); });
  return (day: DayType, period: TimePeriod) => { page.rerender(<Page day={day} period={period} />); return squash(page.container.textContent ?? ''); };
}

/** Every day and part of the day where the card's text and the compare's lines differ, and how many lines were held. */
async function differences(at: Cut, code: StopCardCode, compare: StopCardCode = code) {
  const rows = stopCardRows(compare, at.slug, at.features, at.stopEdges), read = await drawn(at, code), wrong: string[] = [];
  let lines = 0;
  for (const day of DAY_TYPES) for (const period of STOP_CARD_PERIODS) {
    let left = read(day, period);
    const want = [...rows].flatMap(([key, stops]) => {
      const row = stops.get(at.stop), [, d, p] = key.split('|');
      return row && d === day && p === period ? [squash(key.includes(ROUTE_LIST_ROW) ? row.words : `${row.label}${row.words}`)] : [];
    }).sort((a, b) => b.length - a.length);
    for (const line of want) {
      lines++;
      if (!left.includes(line)) wrong.push(`${day} ${period}: the card has no "${line}"`);
      left = left.replace(line, '#');
    }
    if (/every\d|\dtrips?from|Irregular|Runsonly/.test(left)) wrong.push(`${day} ${period}: the card also says "${left}"`);
  }
  return { lines, wrong };
}

let code: StopCardCode;
beforeAll(async () => { code = await loadStopCardCode(); });
afterEach(() => { document.body.innerHTML = ''; });

describe('a drawn stop card says what the compare reads (CIV-7684)', () => {
  it.each([
    ['ids that share a number: Champaign 70', 'mtd-champaign'],
    ['a stop only a branch serves: BARTA 17', 'barta'],
    ['a route with no value there: ABQ Ride 11', 'abqride'],
    ['a station with several platforms: 19th Street Oakland', 'bart'],
  ])('%s', async (_name, slug) => {
    const { lines, wrong } = await differences(cut(slug), code);
    expect(wrong).toEqual([]);
    expect(lines).toBeGreaterThan(0);
  });
});

// Each fault the old compare had, put back into the compare's side only: the check above has to see it.
describe('the check sees each of the old compare\'s faults', () => {
  const without = (drop: (stop: NonNullable<ReturnType<StopCardCode['open']>>) => object): StopCardCode => ({ ...code, open: (layers, id) => { const stop = code.open(layers, id); return stop && { ...stop, ...drop(stop) }; } });
  it('reading one of the ids that share a number', async () => {
    const at = cut('mtd-champaign'), ids = at.features.filter(f => f.properties?.routeShortName === '70' && f.properties.day === 'Saturday').map(f => f.properties!.routeId as string);
    const one = { ...at, features: at.features.filter(f => f.properties?.routeId !== ids[0]) };
    const compare: StopCardCode = { ...code, open: (_layers, id) => code.open({ [at.slug]: { type: 'FeatureCollection', features: one.features.map(f => ({ ...f, properties: { ...f.properties, agencySlug: at.slug } })) } }, id), reader: (_layers, stop, file) => code.reader({ [at.slug]: { type: 'FeatureCollection', features: one.features.map(f => ({ ...f, properties: { ...f.properties, agencySlug: at.slug } })) } }, stop, file) };
    expect(new Set(ids).size).toBeGreaterThan(1);
    expect((await differences(at, code, compare)).wrong).not.toEqual([]);
  });
  it('leaving out a stop only a branch serves', async () => {
    // A second route on the same branch stays on the card, so only the 17's own line is missing.
    const at = cut('barta'), beside = at.features.map(f => (f.geometry?.type === 'Point'
      ? { ...f, properties: { ...f.properties, routeIds: [...(f.properties!.routeIds as string[]), '99'] } } : { ...f, properties: { ...f.properties, routeId: '99', routeShortName: '99' } }));
    const two = { ...at, features: [...at.features.filter(f => f.geometry?.type !== 'Point'), ...beside] };
    expect((await differences(two, code)).wrong).toEqual([]);
    const { lines, wrong } = await differences(two, code, { ...code, lines: (...args) => code.lines(...args).filter(r => r.route.shortName !== '17') as never });
    expect(wrong).not.toEqual([]);
    expect(lines).toBeGreaterThan(0);
  });
  it('leaving out a route with no value there', async () => {
    expect((await differences(cut('abqride'), code, { ...code, lines: (...args) => code.lines(...args).map(r => ({ ...r, noNumber: undefined })) as never })).wrong).not.toEqual([]);
  });
  it('reading one platform of a station', async () => {
    expect((await differences(cut('bart'), code, without(stop => ({ cardSiblingIdsByAgency: { bart: new Set([cut('bart').stop]) } })))).wrong).not.toEqual([]);
  });
});
