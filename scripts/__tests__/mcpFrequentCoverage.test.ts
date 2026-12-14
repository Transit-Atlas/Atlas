import { describe, expect, it } from 'vitest';
import { coverageHandlers } from '../../mcp/coverageTools';
import coverageFile from '../../shared/data/frequent-coverage-metros.json';
import { COVERAGE_METROS_RULE_TEXT } from '../../src/data/frequentCoverageMetrosRule';

// CIV-2013: the tool serves the chart's default window, the first.
const coverageMetros = coverageFile.windows[0];

// CIV-2079: the coverage table as a dated, cited table; no figure for a city outside it.
const call = (args: Record<string, unknown>) => coverageHandlers.frequent_coverage(args) as Promise<Record<string, any>>;

describe('frequent_coverage', () => {
  it('gives a metro the chart’s own figures, with the run’s date and rule', async () => {
    const r = await call({ city: 'Toronto' });
    const toronto = coverageMetros.countries.find(c => c.country === 'canada')!.metros.find(m => m.name === 'Toronto')!;
    expect(r.metros[0]).toMatchObject({ metro: 'Toronto', country: 'Canada', withinWalkOfEvery15: `${(toronto.fifteenMinute * 100).toFixed(1)}%` });
    expect(r.source.figuresAsOf).toBe('2026-11-23');
    expect(r.source.weekdayHours).toBe('7 AM–7 PM');
    expect(r.source.rule).toBe(coverageFile.source.rule);
  });

  it('finds a metro by one part of its name', async () => {
    expect((await call({ city: 'Kitchener' })).metros[0].metro).toMatch(/Kitchener/);
  });

  it('says plainly when a city has no figure', async () => {
    const r = await call({ city: 'Lethbridge' });
    expect(r.metros).toEqual([]);
    expect(r.note).toMatch(/no coverage figure for Lethbridge/);
  });

  it("gives a city's country total and other metros to compare with (#2328)", async () => {
    const r = await call({ city: 'Toronto' });
    const canada = coverageMetros.countries.find(c => c.country === 'canada')!;
    expect(r.comparison).toHaveLength(1);
    expect(r.comparison[0]).toMatchObject({ country: 'Canada', metrosCounted: canada.metroCount });
    expect(r.comparison[0].metros).toHaveLength(canada.metros.length);
  });

  it('lists a whole country', async () => {
    const r = await call({ country: 'Canada' });
    expect(r.countries).toHaveLength(1);
    expect(r.countries[0].metros.length).toBe(coverageMetros.countries.find(c => c.country === 'canada')!.metros.length);
  });

  // #1572 (CIV-5099): "48 counted, 10 listed" read as unexplained, and the rule as a typo.
  it('says how many metros it lists beside how many the country figure counts, and words the rule plainly', async () => {
    const r = await call({ country: 'Canada' });
    const canada = coverageMetros.countries.find(c => c.country === 'canada')!;
    expect(r.countries[0]).toMatchObject({ metrosCounted: canada.metroCount, metrosListed: canada.metros.length });
    expect(r.source.whichMetrosNote).toBe(COVERAGE_METROS_RULE_TEXT);
    expect(COVERAGE_METROS_RULE_TEXT).not.toMatch(/0% at 15 min/);
    expect(COVERAGE_METROS_RULE_TEXT).toContain('not only the ones listed');
  });
});

describe("frequent_coverage's description names the served run's hours (#2282)", () => {
  it('gives the weekday window from the coverage file, not period names it does not read', async () => {
    const { TOOLS } = await import('../../mcp/toolDefs');
    const { timeRange } = await import('../../shared/timeText');
    const d = TOOLS.find(t => t.name === 'frequent_coverage')!.description;
    expect(d).toContain(timeRange(coverageMetros.start, coverageMetros.end));
    expect(d).not.toMatch(/peak|midday/i);
  });
});
