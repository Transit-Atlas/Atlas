import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { ScheduleRouteSection } from '../Fleet';
import { STUDIO_CHANGES_TEXT } from '../../../../shared/studioWording';
import { PAGE_NAMES } from '../../../../shared/pageNames';
import { studioBeforeAfterFile, type StudioRouteChange } from '../../../../shared/studioBeforeAfter';

// Schedules: an unchanged route has no change entry, so its card used to stop at the header. It now says so in the
// shared line, under the card's usual Schedules section. Fleet has the same top-bar search as Schedules, and a pick
// there opens the route on Schedules, the page that opens routes (Fleet itself has no one-route view).
const src = (p: string) => readFileSync(p, 'utf8');
const beforeDate = '20261012';
const afterDate = '20261103';
const noChanges = STUDIO_CHANGES_TEXT.noChanges('Oct 12, 2026', 'Nov 3, 2026');

const day = (headway: number) => ({ headway: { midday: headway }, trips: 40, first: 360, last: 1080, runMinutes: [30] });
const change: StudioRouteChange = { route: '504', name: null, before: day(15), after: day(10), size: 'frequency' };

describe("Schedules' unchanged route card", () => {
  it('says there were no changes between the two dates, in the shared words', () => {
    expect(STUDIO_CHANGES_TEXT.noChanges('Oct 12, 2026', 'Nov 3, 2026')).toBe('No changes to this route between Oct 12, 2026 and Nov 3, 2026.');
    render(<ScheduleRouteSection change={null} routeInSchedules beforeDate={beforeDate} afterDate={afterDate} period="midday" />);
    expect(screen.getByText(noChanges)).toBeTruthy();
    expect(screen.getByText(PAGE_NAMES.studioSchedules)).toBeTruthy();
  });

  it('a route in neither schedule gets no section at all, never a claim it was compared', () => {
    const { container } = render(<ScheduleRouteSection change={null} routeInSchedules={false} beforeDate={beforeDate} afterDate={afterDate} period="midday" />);
    expect(container.textContent).toBe('');
    expect(container.textContent).not.toContain('No changes to this route');
  });

  it('only a route compared unchanged gets the line, not one merely drawn on either side', () => {
    // The failing shape, built by the real file builder: 504 changed only on Saturday, so the Weekday page has no
    // change entry for it and it is not in `unchanged`, yet its Weekday lines are drawn on both sides.
    const inputDay = (headway: number) => ({ headway: { midday: headway }, trips: 40, first: 360, last: 1080, runMinutes: { '0': 30 } });
    const line: Array<[number, number]> = [[0, 0], [1, 1]];
    const side = { routes: { '504': { days: { Weekday: { lines: [line] } } } } };
    const file = studioBeforeAfterFile({
      slug: 'x',
      before: { file: 'before.zip', date: beforeDate },
      after: { file: 'after.zip', date: afterDate },
      comparedDays: ['Weekday', 'Saturday'],
      notRead: {},
      added: [],
      removed: [],
      changed: [{ route: '504', longName: null, days: { Saturday: { before: inputDay(60), after: inputDay(30) } } }],
      unchanged: [],
    }, { before: side, after: side });
    expect(file.changes.some(c => c.route === '504')).toBe(false);
    expect(file.unchanged).not.toContain('504');
    expect(Object.keys(file.lines!.before)).toContain('504');
    expect(Object.keys(file.lines!.after)).toContain('504');
    // Fleet must decide from `unchanged` alone: drawn lines would print that false line for this route.
    const fleet = src('src/apps/studio/Fleet.tsx');
    expect(fleet).toMatch(/const routeInSchedules = openRoute \? file\.unchanged\.includes\(openRoute\) : false;/);
    expect(fleet).not.toMatch(/openRoute in \(file\.lines/);
    expect(fleet).toMatch(/<ScheduleRouteSection change=\{change\} routeInSchedules=\{routeInSchedules\}/);
  });

  it('a changed route still shows its figures, not the no-changes line', () => {
    const { container } = render(<ScheduleRouteSection change={change} routeInSchedules beforeDate={beforeDate} afterDate={afterDate} period="midday" />);
    expect(container.textContent).not.toContain('No changes to this route');
    expect(container.textContent).toContain(STUDIO_CHANGES_TEXT.trips);
  });
});

describe("Fleet's top-bar search", () => {
  it('renders the route search on Fleet too, with a pick opening Schedules on that route', () => {
    const fleet = src('src/apps/studio/Fleet.tsx');
    expect(fleet).not.toContain("searchOpen && view === 'schedules'");
    expect(fleet).toMatch(/searchOpen \? \(\s*<StudioRouteSearch agencySlug=\{slug\} agencyName=\{agency\} routes=\{searchRoutes\} onPick=\{onSearchPick\}/);
    expect(fleet).toMatch(/const onSearchPick = view === 'schedules' \? setRoute : \(onOpenSchedulesRoute \?\? setRoute\);/);
  });

  it("Studio gives Fleet's pick the Schedules page", () => {
    expect(src('src/apps/studio/Studio.tsx')).toContain("onOpenSchedulesRoute={r => pick({ page: 'schedules', route: r })}");
  });
});
