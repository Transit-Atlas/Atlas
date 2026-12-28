import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as data from './atlasData';
import { LISTING_END_NOT_SAID } from './listingEnd';
import { SERVER_TOOLS } from './serverTools';
import { slimCatalog } from './splitBuild';
import { withScheduleWarning } from './toolHelpers';
import type { AtlasStore } from '../shared/mcpStore';

// CIV-7090: Studio said YARTS's Sonora HWY 120 runs every weekday until May 28, 2027; its last day was September 30, 2026.
const yarts = { slug: 'yarts', name: 'YARTS', timezone: 'America/Los_Angeles', lastFeedExpiry: '20270528', listingEndedOn: '20260930' };
const ferries = { slug: 'wsf', name: 'Washington State Ferries', timezone: 'America/Los_Angeles', lastFeedExpiry: '20270131', listingEndedOn: '20261224' };
const plain = { slug: 'kingston', name: 'Kingston Transit', timezone: 'America/Toronto', lastFeedExpiry: '20270502' };
const LAST: Record<string, Record<string, string>> = { yarts: { f: '20260926', s: '20260930', m: '20270528' }, wsf: { s: '20261226' } };
const ROUTES = [['f', 'Fresno'], ['s', 'Sonora'], ['m', 'Merced']];
const SENTENCE = 'This agency’s scheduled service for most routes ended Sep 30, 2026, and they haven’t released updated data.';
/** The tools whose figures aren't the map week's: they say a route's last day and hide nothing. */
const OTHER_DATES = ['route_history', 'schedule_changes', 'route_now'];

const store = (catalog: object[] = [yarts, ferries, plain], last: typeof LAST | null = LAST) => ({
  catalog: async () => catalog, available: async () => new Set(['yarts', 'wsf', 'kingston']),
  meta: async () => new Map(),
  summaries: async () => ROUTES.map(([id, n]) => ({ key: id, name: n, shortName: n, longName: null, mode: 'Bus', routeIds: [id] })),
  routeNames: async () => ROUTES.map(([id, n]) => [id, n, null, 'Bus']),
  routeRows: async () => [{}],
  ...(last ? { routeLastDays: async (slug: string) => last[slug] ?? null } : {}),
}) as unknown as AtlasStore;
const on = (day: string) => { vi.stubEnv('ATLAS_MCP_TODAY', day); vi.setSystemTime(new Date(`${day}T20:00:00Z`)); };
const ask = async (args: object, tool = 'route_frequency', answer: object = {}) =>
  await withScheduleWarning({ [tool]: (_args: Record<string, unknown>) => ({ agency: (args as { agency?: string }).agency, everyMinutes: 60, ...answer }) })[tool](args as Record<string, unknown>) as Record<string, unknown>;

describe('an agency whose file lists most routes only to a date', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); on('2026-12-28'); data.useStore(store()); });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllEnvs(); });

  it.each(SERVER_TOOLS.map(t => t.name))('%s says so, and never dates a route past its own last day', async tool => {
    const whole = await ask({ agency: 'YARTS' }, tool);
    expect(whole.mostRoutesEnd).toBe(SENTENCE);
    expect(whole.scheduleValidThroughNote).toContain('but most of its routes ended Sep 30, 2026');
    expect(whole.routesPastLastDay).toEqual(['Fresno | 2026-09-26 | too long ago: give no figures for it', 'Sonora | 2026-09-30']);
    const route = await ask({ agency: 'YARTS', route: 'Sonora' }, tool);
    expect(route).toMatchObject({ mostRoutesEnd: SENTENCE, scheduleValidThrough: '2026-09-30' });
    expect(route.routeEnded).toContain("Sonora's last day in the agency's schedule was September 30, 2026.");
    expect(JSON.stringify(route)).not.toContain('2027');
  });
  it('shows an ended route\'s figures to day 90 and not after, and never hides its history', async () => {
    on('2026-12-29');
    expect(await ask({ agency: 'YARTS', route: 'Sonora' })).toHaveProperty('everyMinutes');
    on('2026-12-30');
    const hidden = await ask({ agency: 'YARTS', route: 'Sonora' });
    expect(hidden).not.toHaveProperty('everyMinutes');
    expect(hidden).toMatchObject({ figuresHidden: true, mostRoutesEnd: SENTENCE });
    for (const tool of OTHER_DATES) expect(await ask({ agency: 'YARTS', route: 'Sonora' }, tool), tool).toHaveProperty('everyMinutes', 60);
  });
  it('says a route that still runs has old figures, only where the figures are that week\'s', async () => {
    const merced = await ask({ agency: 'YARTS', route: 'Merced' });
    expect(merced).toMatchObject({ scheduleValidThrough: '2027-05-28', everyMinutes: 60, figuresFrom: "These figures are from the last full week before most of the agency's routes ended (September 30, 2026). This route still runs, and its times may have changed since." });
    expect(merced).not.toHaveProperty('routeEnded');
    for (const tool of OTHER_DATES) expect(await ask({ agency: 'YARTS', route: 'Merced' }, tool), tool).not.toHaveProperty('figuresFrom');
  });
  it('takes the earlier last day of two routes asked together', async () => {
    expect((await ask({ agency: 'YARTS', from_route: 'Merced', to_route: 'Sonora' }, 'transfer_waits')).scheduleValidThrough).toBe('2026-09-30');
    expect((await ask({ agency: 'YARTS', from_route: 'Merced', to_route: 'Sonora', to_agency: 'Kingston Transit' }, 'transfer_waits')).scheduleValidThrough).toBe('2027-05-28');
  });
  it('keeps each route\'s own end where several are compared', async () => {
    const rows = (...names: string[]) => ({ routes: names.map(route => ({ route, trips: 2 })) });
    const compare = async (...names: string[]) => await ask({ agency: 'YARTS', routes: ['Merced', 'Fresno', 'Sonora'] }, 'trip_time', rows(...names)) as { routes: Array<Record<string, unknown>> } & Record<string, unknown>;
    const all = await compare('Merced', 'Fresno', 'Sonora');
    expect(all.scheduleValidThrough).toBe('2027-05-28');
    expect(all.figuresFrom).toContain('The figures for Merced are from the last full week');
    expect(all.routes[0]).toEqual({ route: 'Merced', trips: 2 });
    expect(all.routes[1]).toMatchObject({ route: 'Fresno', figuresHidden: true });
    expect(all.routes[1]).not.toHaveProperty('trips');
    expect(all.routes[2]).toMatchObject({ trips: 2, routeEnded: expect.stringContaining('September 30, 2026') });
    // Only an ended route serves the two stops: no later date, and nothing said of the figures of a route that isn't there.
    const ended = await compare('Sonora');
    expect(ended).toMatchObject({ scheduleValidThrough: '2026-09-30', routes: [{ trips: 2 }] });
    expect(ended).not.toHaveProperty('figuresFrom');
    expect(JSON.stringify(ended)).not.toContain('2027');
    expect(await ask({ agency: 'YARTS', routes: ['Fresno'] }, 'trip_time')).toHaveProperty('figuresHidden', true);
  });
  it('marks an ended route\'s own row in an answer about a stop, found by id too', async () => {
    const { routes } = await ask({ agency: 'YARTS' }, 'stop_frequency', { routes: [{ route: 'f', name: 'f — Fresno', trips: 1 }, { route: 'm', trips: 3 }] }) as { routes: object[] };
    expect(routes[0]).toEqual({ route: 'f', name: 'f — Fresno', figuresHidden: true, routeEnded: expect.stringContaining("Fresno's last day") });
    expect(routes[1]).toEqual({ route: 'm', trips: 3 });
  });
  it('ends an answer read from ended routes only when the last of them did', async () => {
    const both = (...routes: string[]) => ask({ agency: 'YARTS' }, 'combined_frequency', { routes, byWindow: [] });
    expect(await both('Fresno')).toMatchObject({ scheduleValidThrough: '2026-09-26', figuresHidden: true });
    expect(await both('Fresno')).not.toHaveProperty('byWindow');
    expect(await both('Fresno', 'Sonora')).toMatchObject({ scheduleValidThrough: '2026-09-30', byWindow: [], routeEnded: expect.stringContaining('Sonora') });
    expect(await both('Merced', 'Sonora')).toMatchObject({ scheduleValidThrough: '2027-05-28', byWindow: [] });
  });
  it('gives a ranking row the agency\'s own end-date sentence', async () => {
    const row = { scheduleValidThrough: '2027-05-28', scheduleValidThroughNote: 'the schedule runs until May 28, 2027.' };
    const { ranking } = await ask({}, 'rank_agencies', { ranking: [{ agency: 'YARTS', ...row }, { agency: 'Kingston Transit', ...row }] }) as { ranking: Array<typeof row> };
    expect(ranking[0].scheduleValidThroughNote).toContain('but most of its routes ended Sep 30, 2026');
    expect(ranking[1].scheduleValidThroughNote).toBe(row.scheduleValidThroughNote);
  });
  it('says "ends" before the date, and calls no route ended yet', async () => {
    on('2026-09-28');
    const answer = await ask({ agency: 'YARTS', route: 'Sonora' });
    expect(answer.mostRoutesEnd).toBe('This agency’s scheduled service for most routes ends Sep 30, 2026, and they haven’t released updated data.');
    expect(answer.scheduleEndsSoon).toContain('2026-09-30');
    expect(answer).not.toHaveProperty('routeEnded');
    expect(await ask({ agency: 'YARTS', route: 'Merced' })).not.toHaveProperty('figuresFrom');
  });
  it('names the agency in an answer about several', async () => {
    const answer = await ask({}, 'compare_agencies', { agencies: [{ agency: 'YARTS' }, { agency: 'Kingston Transit' }, { agency: 'Washington State Ferries' }] });
    expect(answer.mostRoutesEnd).toEqual([`YARTS: ${SENTENCE}`]);
  });
  it('says nothing of the ferries until CIV-7806 brings their newer file, or of an agency with no such date', async () => {
    expect(LISTING_END_NOT_SAID).toEqual({ wsf: 'CIV-7806' });
    for (const agency of ['Washington State Ferries', 'Kingston Transit']) for (const args of [{ agency }, { agency, route: 'Sonora' }]) {
      const answer = await ask(args);
      for (const field of ['mostRoutesEnd', 'routeEnded', 'figuresFrom', 'routesPastLastDay']) expect(answer, agency).not.toHaveProperty(field);
    }
  });
  it('still says it on a release built before the last days were kept, and keeps the date in the hosted catalog', async () => {
    data.useStore(store(undefined, null));
    expect((await ask({ agency: 'YARTS', route: 'Sonora' })).mostRoutesEnd).toBe(SENTENCE);
    expect(slimCatalog([yarts])[0].listingEndedOn).toBe('20260930');
    expect(slimCatalog([plain])[0]).not.toHaveProperty('listingEndedOn');
  });
});
