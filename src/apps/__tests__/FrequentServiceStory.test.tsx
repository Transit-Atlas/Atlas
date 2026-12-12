import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
// The story map's MapLibre worker URL is a Vite build import (?worker&url) the test runner can't load; no map is drawn here.
vi.mock('../../lib/maplibreWorker', () => ({}));
import FrequentServiceStory from '../FrequentServiceStory';
import { frequentCoverageWindows, frequentServiceDefinitionSample, frequentServiceStoryResearchRecord, frequentServiceStoryStats, frequentWeekendCities } from '../../data/frequentServiceStory';
import recheck from '../../data/definition-recheck-2026-10-30.json';
import { WIPED_OUT_MIN_THIRTY } from '../../data/frequentCoverageMetrosRule';

const agencies = [{ slug: 'ttc', name: 'Toronto Transit Commission' }] as any;

describe('FrequentServiceStory', () => {
  it('guides readers from the research question through the verified examples', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    expect(screen.getByRole('heading', { name: 'What does a missed vehicle cost?' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Most agencies pick 15 minutes.' })).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByText(/at the slowest wait its source gives for weekday daytime service/)).toBeInTheDocument();
  });

  it('hands readers off to the existing map', () => {
    const onExploreMap = vi.fn();
    render(<FrequentServiceStory agencies={agencies} onExploreMap={onExploreMap} />);
    fireEvent.click(screen.getByRole('button', { name: /Find your city/i }));
    expect(onExploreMap).toHaveBeenCalledOnce();
  });

  it('picks a threshold bar the split bar’s way: it fades the other bars and highlights its name, without agency tabs', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const tenMinuteButton = screen.getByRole('button', { name: /^10 min: 3 agencies/ });
    fireEvent.click(tenMinuteButton);
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(tenMinuteButton.querySelector('[data-active="true"]')).not.toBeNull();
    const fifteen = screen.getByRole('button', { name: /^15 min: 40 agencies/ });
    expect((fifteen.querySelector('[style*="width"]') as HTMLElement).style.opacity).toBe('0.35');
  });

  it('highlights the most common threshold, 15 min, until another bar is picked (CIV-1286)', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const bar = (min: number) => screen.getByRole('button', { name: new RegExp(`^${min} min: `) });
    const fill = (min: number) => (bar(min).querySelector('[style*="width"]') as HTMLElement).style.opacity;
    expect(bar(15).querySelector('[data-active="true"]')).not.toBeNull();
    expect([fill(15), fill(10)]).toEqual(['', '0.35']);
    fireEvent.mouseEnter(bar(10));
    expect([fill(10), fill(15)]).toEqual(['', '0.35']);
    fireEvent.mouseLeave(bar(10).parentElement!);
    expect(bar(15).querySelector('[data-active="true"]')).not.toBeNull();
  });

  it("says how many agencies the chart shows, from the data (Ryan’s caption, 2026-11-02)", () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    expect(screen.getByText(`This chart shows the ${frequentServiceStoryStats.chartedAgencies} agencies that publish a specific number of minutes.`, { exact: false })).toBeInTheDocument();
  });

  it("bridges the montage and the map with Ryan’s approved text, word for word (version A, 2026-11-02)", () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const bridge = [...screen.getByRole('heading', { name: 'Every map tells it differently.' }).closest('section')!.querySelectorAll('p')].map(p => p.textContent!.replace(/[\u2060\u00a0\u202f]/g, m => (m === '\u2060' ? '' : ' ')));
    expect(bridge).toEqual([
      "Each agency decides what its map shows, so one map is hard to compare with the next. The TTC’s own 10-minute network runs every 10 min or better from 6 AM to 1 AM (from 8 AM on Sundays). The map below uses a broader test: every 15 min or better on weekday daytimes. Vancouver and Los Angeles both draw the line at 15 minutes, but Vancouver checks it until 9 PM every day of the week, and Los Angeles only on weekdays until 6 PM. Washington, DC has two levels, one at 12 minutes and one at 20. Miami-Dade’s map doesn’t use the word frequent at all. It colours every route by how often the bus comes at weekday midday.",
      "The maps also differ in what they draw. Vancouver’s and Portland’s show only the frequent network, so a slower route isn’t on the map. Toronto’s, Ottawa’s and Seattle’s draw every route and mark the frequent ones. Seattle also counts two routes that share a street as frequent together, which none of the other maps here do.",
      "Atlas starts from the schedules instead. Here is Toronto’s network, built from the TTC’s own schedule data, one step at a time.",
    ]);
  });

  it('pins the story map below the sticky header at every width, through the last stage (#1310)', () => {
    const { container } = render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const section = container.querySelector('section[aria-labelledby="network-story-heading"]')!;
    const pinned = section.querySelector('[data-story-stage="0"]')!.parentElement!.previousElementSibling!;
    // top-16 (4rem, 56px at the site's 14px root) clears the page header (42px on phones, 53px from sm); no lg: prefix, so phones pin too.
    expect(pinned.className.split(' ')).toEqual(expect.arrayContaining(['sticky', 'top-16', 'lg:top-24']));
    expect(pinned.className).not.toContain('lg:sticky');
    // The space after the last step keeps the map pinned while the last stage is read.
    expect(section.querySelector('[data-story-stage="3"]')!.parentElement!.className).toContain('pb-[60vh]');
  });

  it('fills the phone screen under the header with the pinned map, leaving no empty band (#1310)', async () => {
    const { readFileSync } = await import('node:fs');
    const map = readFileSync('src/components/FrequentServiceStoryMap.tsx', 'utf8');
    // top-16 is 4rem: the figure below lg is the rest of the screen; from lg, top-24 with 2rem below.
    expect(map).toContain('h-[calc(100dvh-4rem)] lg:h-[calc(100dvh-8rem)]');
  });

  it('counts the Canada and US definitions that still held on the October 30 recheck (CIV-1149)', () => {
    const rows = recheck.rows.filter(row => ['Canada', 'United States'].includes(row.country) && Number.isInteger(row.threshold));
    expect(rows).toHaveLength(69);
    expect(frequentServiceStoryStats.namedNumericAgencies).toBe(63);
    expect(frequentServiceStoryStats.recheckLeftOut).toBe(6);
    expect(frequentServiceStoryStats.recheckedAgencies).toBe(69);
  });

  it('applies the tier rule: fastest multi-route frequent tier, slowest weekday daytime wait (CIV-1178)', () => {
    // CTtransit and Intercity Transit leave (one-corridor and one-route tiers); ART 10→12, CapMetro 20→15,
    // RTC 20→15, DRT 15→20, Fort McMurray 15→25 (its own 25 bar). CATS (15) and LADOT (20) join from the CIV-1258 recheck.
    expect(frequentServiceStoryStats.chartedAgencies).toBe(61);
    expect(frequentServiceStoryStats.headwayBars).toEqual([
      { minutes: 10, agencies: 3, agenciesOct11: 3 },
      { minutes: 12, agencies: 2, agenciesOct11: 3 },
      { minutes: 15, agencies: 40, agenciesOct11: 41 },
      { minutes: 20, agencies: 6, agenciesOct11: 8 },
      { minutes: 25, agencies: 1, agenciesOct11: 1 },
      { minutes: 30, agencies: 9, agenciesOct11: 9 },
    ]);
    expect(frequentServiceStoryStats.headwayBars.reduce((sum, bar) => sum + bar.agencies, 0)).toBe(61);
  });

  it('says in Method that the chart was checked again (CIV-1149)', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={vi.fn()} />);
    expect(screen.getByText(/Between October 30 and November 3, we opened the source again for each of the 69 agencies the chart counted\. 63 still matched and 61 stay in the chart\. 6 are left out:/)).toBeInTheDocument();
  });

  it('uses the shared method template: Date updated, and Sources in place of Review boundary (CIV-1167)', () => {
    const { container } = render(<FrequentServiceStory agencies={agencies} onExploreMap={vi.fn()} />);
    const method = screen.getByRole('heading', { name: 'Method' }).closest('section')!;
    expect([...method.querySelectorAll('strong')].map(el => el.textContent)).toEqual(['Date conducted:', 'Date updated:', 'Sample:', 'Sources:', 'What counted:', 'How we handled numbers:', 'Rechecked:', 'Limitations:']);
    expect(method).toHaveTextContent('Date updated: November 3, 2026.');
    expect(container).not.toHaveTextContent('Review boundary');
  });

  it('credits the share picture shelter photo in Sources (CIV-1259)', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={vi.fn()} />);
    const method = screen.getByRole('heading', { name: 'Method' }).closest('section')!;
    expect(method).toHaveTextContent('Shelter photo: Dillan Payne, CC BY-SA 4.0, cut out and adapted.');
    expect(screen.getByRole('link', { name: 'Dillan Payne' })).toHaveAttribute('href', 'https://commons.wikimedia.org/wiki/File:TTC_Bus_Stop_on_Port_Union_Road,_April_30_2026.jpg');
    expect(screen.getByRole('link', { name: 'CC BY-SA 4.0' })).toHaveAttribute('href', 'https://creativecommons.org/licenses/by-sa/4.0/');
  });

  it('gives screen readers the chart as a table, with no visible toggle (CIV-1281)', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    expect(screen.queryByText('Show as a table')).toBeNull();
    const chart = screen.getByRole('group', { name: /Interactive chart showing the number of agencies/ });
    expect(chart).toHaveAttribute('aria-details', screen.getByRole('table', { name: 'Most agencies pick 15 minutes.' }).parentElement!.id);
    expect(screen.getByRole('columnheader', { name: /^Agencies, Oct\s30$/ })).toBeInTheDocument();
  });

  it('reads the intro count and the story agency from the definitions file (CIV-87)', () => {
    expect(frequentServiceDefinitionSample).toMatchObject({ agencies: 428, blocked: 2, canada: 85, unitedStates: 343, namedNetwork: 80, withWait: 69 });
    expect(frequentServiceStoryResearchRecord).toEqual({ agencyId: 'ttc', agencyName: 'Toronto Transit Commission' });
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    expect(screen.getByText(/We checked how 428 agencies define frequent service on their own websites/)).toBeInTheDocument();
    expect(screen.getByText(/at 428 agencies Atlas covers in Canada \(85\) and the United States \(343\)\. We couldn’t check 2 others because their websites block automated visits\./)).toBeInTheDocument();
  });


  it('CIV-1603: shows the agencies checked, with a named network and with a number, from the method box’s counts', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const counts = screen.getAllByRole('button', { name: /^(Checked|Named frequent network|Say how often|In the chart above): / }).map(b => b.getAttribute('aria-label'));
    expect(counts).toEqual([
      `Checked: ${frequentServiceDefinitionSample.agencies} agencies`,
      `Named frequent network: ${frequentServiceDefinitionSample.namedNetwork} agencies`,
      `Say how often: ${frequentServiceDefinitionSample.withWait} agencies`,
      `In the chart above: ${frequentServiceStoryStats.chartedAgencies} agencies`,
    ]);
  });

  it('CIV-2013: the coverage section picks its weekday hours, 7 AM–7 PM by default, and every figure follows the pick', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const group = screen.getByRole('group', { name: 'Weekday hours' });
    const [day, evening] = frequentCoverageWindows;
    const pill = (name: string) => Array.from(group.querySelectorAll('button')).find(b => b.textContent === name)!;
    expect(pill('7 AM–7 PM').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/on weekdays from 7 AM to 7 PM\./)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`about ${day.interpretation.canadaThirtyToFifteenRatio} times as many people in Canada`))).toBeInTheDocument();
    fireEvent.click(pill('7 AM–10 PM'));
    expect(pill('7 AM–10 PM').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByText(/on weekdays from 7 AM to 10 PM\./)).toBeInTheDocument();
    expect(screen.getByText(new RegExp(`about ${evening.interpretation.canadaThirtyToFifteenRatio} times as many people in Canada`))).toBeInTheDocument();
  });

  it('CIV-1603: shows each city’s weekday and Sunday routes at 15 min, and at 30 min when picked', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    const toronto = frequentWeekendCities.find(city => city.city === 'Toronto')!;
    expect(screen.getByRole('button', { name: `Toronto, ${toronto.sunday15} routes on Sundays` })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '≤30 min' }));
    expect(screen.getByRole('button', { name: `Toronto, ${toronto.sunday30} routes on Sundays` })).toBeInTheDocument();
  });

  it('CIV-1577: the city chart reads Ryan’s OK’d wording, and Toronto’s figures follow the hours picker', () => {
    render(<FrequentServiceStory agencies={agencies} onExploreMap={() => {}} />);
    // "a fifth or more" in the paragraph and caption is the rule's 30-minute floor.
    expect(WIPED_OUT_MIN_THIRTY).toBe(0.2);
    expect(screen.getByText('In Toronto, 59% of people live within a 10-minute walk of service every 15 minutes or better, and 79% at every 30. In some cities the threshold is the whole difference: nobody lives near 15-minute service, but a fifth or more live near 30-minute service.')).toBeInTheDocument();
    expect(screen.getByText('The 10 largest metro areas in each country, plus other metro areas over 250,000 people where nobody lives near 15-minute service but a fifth or more live near 30-minute service.')).toBeInTheDocument();
    expect(screen.getAllByText('Nobody near 15-minute service').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Placeholder/i)).not.toBeInTheDocument();
    const group = screen.getByRole('group', { name: 'Weekday hours' });
    fireEvent.click(Array.from(group.querySelectorAll('button')).find(b => b.textContent === '7 AM–10 PM')!);
    expect(screen.getByText(/^In Toronto, 56% of people .* and 75% at every 30\./)).toBeInTheDocument();
  });
});
