import { describe, expect, it } from 'vitest';
import type { Agency } from '../../App';
import { MAP_EXPORT_TITLES } from '../../../shared/noticeCopy';
import { COLOR_VISION_HEADWAY_TIERS, HEADWAY_TIERS, getNightServiceColor, getNightServiceTierColor } from '../../../shared/colors';
import {
  buildExportKey,
  buildExportSourceLine,
  buildExportCredits,
  describeDayAndPeriod,
  describeHeadwayFilter,
  describeMapExport,
  keyCandidates,
  pickExportPlace,
  slugifyForFilename,
  type MapExportState,
  type RenderedRouteSample,
} from '../mapExportDetails';

const agency = (slug: string, name: string, extra: Partial<Agency> = {}): Agency => ({ slug, name, center: [0, 0], url: '', ...extra });

const AGENCIES: Agency[] = [
  agency('ttc', 'Toronto Transit Commission', { region: 'Ontario', cities: ['Toronto, Ontario'] }),
  agency('miway', 'MiWay (Mississauga)', { region: 'Ontario', cities: ['Mississauga, Ontario'] }),
  agency('brampton', 'Brampton Transit', { region: 'Ontario', cities: ['Brampton, Ontario'] }),
  agency('stm', 'STM (Montréal)', { region: 'Quebec', cities: ['Saint-Laurent, Quebec'] }),
  agency('mbta', 'Massachusetts Bay Transportation Authority', { region: 'Massachusetts', cities: ['Dorchester, Massachusetts'] }),
  agency('go', 'GO Transit', { region: 'Ontario', displayArea: 'Greater Toronto and Hamilton Area', cities: ['Mississauga, Ontario'] }),
];

function samples(counts: Record<string, number>, color = '#22863a'): RenderedRouteSample[] {
  return Object.entries(counts).flatMap(([slug, n]) => Array.from({ length: n }, (_, i) => ({ agencySlug: slug, routeKey: `${slug}::${i}`, color })));
}

const BASE: MapExportState = {
  view: 'frequency',
  viewTitle: MAP_EXPORT_TITLES.frequency,
  colorMode: 'default',
  maxHeadway: 20,
  day: 'Saturday',
  period: 'midday',
  zoom: 12,
};

describe('filter wording', () => {
  it('matches the app filter labels', () => {
    expect(describeHeadwayFilter(20)).toBe('≤20 min');
    expect(describeHeadwayFilter(Infinity)).toBe('All frequencies');
    expect(describeDayAndPeriod('Saturday', 'midday')).toBe('Saturday midday');
    expect(describeDayAndPeriod('Weekday', 'amPeak')).toBe('Weekday AM peak');
    expect(describeDayAndPeriod('Sunday', 'all')).toBe('Sunday, across the day');
  });
});

describe('pickExportPlace', () => {
  it('names the city that draws most routes', () => {
    expect(pickExportPlace(samples({ ttc: 40, miway: 3 }), AGENCIES)).toBe('Toronto');
  });

  it('prefers a place written in the agency name over a neighbourhood', () => {
    expect(pickExportPlace(samples({ stm: 20 }), AGENCIES)).toBe('Montréal');
  });

  it('counts routes, not drawn pieces of a route', () => {
    const many = Array.from({ length: 50 }, () => ({ agencySlug: 'miway', routeKey: 'miway::1', color: null }));
    expect(pickExportPlace([...many, ...samples({ ttc: 5 })], AGENCIES)).toBe('Toronto');
  });

  it('leaves the name out unless one place clearly fills the view', () => {
    expect(pickExportPlace(samples({ ttc: 8, miway: 7, brampton: 2 }), AGENCIES)).toBeNull();
    expect(pickExportPlace(samples({ ttc: 10, miway: 8, brampton: 7 }), AGENCIES)).toBeNull();
    expect(pickExportPlace(samples({ ttc: 10, stm: 8, mbta: 7 }), AGENCIES)).toBeNull();
    // A border view: the city that clearly dominates is still named.
    expect(pickExportPlace(samples({ ttc: 30, miway: 6 }), AGENCIES)).toBe('Toronto');
    expect(pickExportPlace(samples({ ttc: 20, miway: 10 }), AGENCIES)).toBeNull();
  });

  it('never names a view after an agency it cannot place', () => {
    expect(pickExportPlace(samples({ unknown: 30 }), AGENCIES)).toBeNull();
    expect(pickExportPlace(samples({ unknown: 10, ttc: 10 }), AGENCIES)).toBeNull();
  });

  it('shows no name when nothing is drawn', () => {
    expect(pickExportPlace([], AGENCIES)).toBeNull();
  });
});

describe('colour key', () => {
  it('lists only tiers whose colour is drawn, in the app order', () => {
    const key = buildExportKey(keyCandidates(BASE), ['#F59E0B', '#22863a', '#123456']);
    expect(key.map(item => item.label)).toEqual(['≤10 min', '≤20 min']);
  });

  it('uses the colour-vision palette when that mode is on', () => {
    const state = { ...BASE, colorMode: 'friendly' as const };
    const key = buildExportKey(keyCandidates(state), [COLOR_VISION_HEADWAY_TIERS[0].color]);
    expect(key).toEqual([{ color: COLOR_VISION_HEADWAY_TIERS[0].color, label: '≤10 min' }]);
    expect(buildExportKey(keyCandidates(state), [HEADWAY_TIERS[0].color])).toEqual([]);
  });

  it('never shows headway tiers for night service', () => {
    // CIV-1329: one shade per night grade; only the drawn ones are listed.
    const key = buildExportKey(keyCandidates({ ...BASE, view: 'night', nightServiceFrequency: 90 }), [getNightServiceColor('default'), getNightServiceTierColor(90, 'default'), HEADWAY_TIERS[0].color]);
    expect(key).toEqual([{ color: getNightServiceColor('default'), label: '≤60 min' }, { color: getNightServiceTierColor(90, 'default'), label: '≤90 min' }]);
  });
});

describe('describeMapExport', () => {
  it('describes a filtered view with a readable file name', () => {
    const details = describeMapExport(BASE, samples({ ttc: 30 }), AGENCIES);
    expect(details.place).toBe('Toronto');
    expect(details.title).toBe('Toronto');
    expect(details.eyebrow).toBe('Transit frequency');
    expect(details.lines).toEqual(['≤20 min · Saturday midday']);
    expect(details.route).toBeNull();
    expect(details.keyTitle).toBeUndefined();
    expect(details.filename).toBe('atlas-toronto-20min-saturday-midday.png');
  });

  it('includes the selected route and modes', () => {
    const details = describeMapExport({ ...BASE, routeLabel: '505 — Dundas', routeShortName: '505', routeColor: '#15803d', selectedModes: [3, 1] }, samples({ ttc: 30 }), AGENCIES);
    expect(details.route).toEqual({ label: 'Route 505 — Dundas', color: '#15803d' });
    expect(details.lines).toEqual(['≤20 min · Saturday midday · Subway/Metro and Bus']);
    expect(details.filename).toBe('atlas-toronto-route-505-20min-saturday-midday.png');
  });

  it('says when zooming out hides routes the filter would allow', () => {
    const details = describeMapExport({ ...BASE, maxHeadway: Infinity, period: 'all', day: 'Weekday', zoom: 6 }, samples({ ttc: 3 }), AGENCIES);
    expect(details.lines).toContain('Zoomed out. Some less frequent routes are hidden.');
    expect(details.filename).toBe('atlas-toronto-all-routes-weekday-across-the-day.png');
  });

  it('uses the view name as the heading and leaves the place out of a multi-city view', () => {
    const details = describeMapExport(BASE, samples({ ttc: 10, stm: 8, mbta: 7 }), AGENCIES);
    expect(details.place).toBeNull();
    expect(details.title).toBe('Transit frequency');
    expect(details.eyebrow).toBeNull();
    expect(details.lines).toEqual(['≤20 min · Saturday midday']);
    expect(details.filename).toBe('atlas-20min-saturday-midday.png');
  });

  it('keeps file names to lowercase letters, numbers and dashes', () => {
    expect(slugifyForFilename('Montréal ≤20m · Saturday')).toBe('montreal-20m-saturday');
    const details = describeMapExport(BASE, samples({ stm: 5 }), AGENCIES);
    expect(details.filename).toMatch(/^[a-z0-9-]+\.png$/);
  });
});

describe('buildExportSourceLine', () => {
  const dated: Agency[] = [
    agency('ttc', 'Toronto Transit Commission', { lastRefreshedAt: '2026-08-07' }),
    agency('miway', 'MiWay (Mississauga)', { lastRefreshedAt: '2026-09-30' }),
    agency('brampton', 'Brampton Transit', { lastRefreshedAt: null }),
  ];
  const RELEASE = '2026-10-10T04:12:00.000Z';

  it('names one agency and uses the release date, not the agency publish date', () => {
    expect(buildExportSourceLine(samples({ ttc: 5 }), dated, RELEASE)).toBe('Schedules from the Toronto Transit Commission · updated Oct 10, 2026 · transitatlas.fyi');
  });

  it('counts several agencies', () => {
    expect(buildExportSourceLine(samples({ ttc: 5, miway: 2, brampton: 1 }), dated, RELEASE)).toBe('Schedules from 3 agencies · updated Oct 10, 2026 · transitatlas.fyi');
  });

  it('leaves the date out only when there is no release date', () => {
    expect(buildExportSourceLine(samples({ ttc: 3 }), dated, null)).toBe('Schedules from the Toronto Transit Commission · transitatlas.fyi');
    expect(buildExportSourceLine(samples({ ttc: 3 }), dated, 'not a date')).toBe('Schedules from the Toronto Transit Commission · transitatlas.fyi');
  });

  it('gives no agency count when some drawn routes have no known agency', () => {
    const mixed = [...samples({ ttc: 2 }), { agencySlug: null, routeKey: 'x', color: '#22863a' }];
    expect(buildExportSourceLine(mixed, dated, RELEASE)).toBe('Transit schedules · updated Oct 10, 2026 · transitatlas.fyi');
    expect(buildExportSourceLine(samples({ unlisted: 2 }), dated, RELEASE)).toBe('Transit schedules · updated Oct 10, 2026 · transitatlas.fyi');
  });

  it('is part of the export description', () => {
    const details = describeMapExport({ ...BASE, releaseGeneratedAt: RELEASE }, samples({ ttc: 5 }), dated);
    expect(details.citation).toBe('Schedules from the Toronto Transit Commission · updated Oct 10, 2026 · transitatlas.fyi');
  });
});

// CIV-4490 (Ryan: "Like in the actual exported pic i mean"): the picture carries every required credit of the agencies
// drawn, in the info panel's words (agencyCredits), each once; none where no agency in view requires one.
describe('buildExportCredits', () => {
  const ccBy = { attribution: 'required', name: 'CC BY 4.0', url: 'https://example.org/licence' } as Agency['dataLicense'];
  const own = { attribution: 'required', name: 'Open Data Licence', url: 'https://example.org/own', credit: 'Contains information licensed under the Open Data Licence.' } as Agency['dataLicense'];
  const list = [
    agency('ttc', 'Toronto Transit Commission', { dataLicense: ccBy }),
    agency('miway', 'MiWay', { dataLicense: own }),
    agency('brampton', 'Brampton Transit'),
  ];
  it('lists each required credit of the agencies drawn, in the info panel\'s words', () => {
    expect(buildExportCredits(samples({ ttc: 3, miway: 2, brampton: 1 }), list))
      .toBe('Schedules provided by Toronto Transit Commission under the CC BY 4.0. · Contains information licensed under the Open Data Licence.');
  });
  it('leaves out agencies not drawn and gives none where nobody requires one', () => {
    expect(buildExportCredits(samples({ miway: 2 }), list)).toBe('Contains information licensed under the Open Data Licence.');
    expect(buildExportCredits(samples({ brampton: 2 }), list)).toBeNull();
  });
});

