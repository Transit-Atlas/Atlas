import { describe, expect, it } from 'vitest';
import { MCP_OVERVIEW_READ_DAYS, overviewDaily, overviewFigures, overviewRowDay, type McpOverviewRow } from '../mcpOverview';
import { MCP_OVERVIEW_DAYS } from '../mcpTesters';

// CIV-5591: the MCP Analytics page's key figures from the server's hourly rows, for the Include tags picked.
const row = (hour: string, tester: string, q: string | null, tags: string | null, calls: number): McpOverviewRow => ({ hour, tester, q, tags, calls });
const rows = [
  row('2026-12-10T15', 'A', 'a', 'external', 3),
  row('2026-12-10T16', 'A', 'a', 'external', 1), // the same question on the same day
  row('2026-12-11T03', 'A', 'b', 'external', 2), // 10 PM on the 10th in Toronto
  row('2026-11-20T12', 'B', ' ', 'external', 2), // a blank ID is no question
  row('2026-11-01T12', 'B', 'c', 'external', 4), // the period before
  row('2026-12-12T12', 'C', 'd', 'internal', 5),
  row('2026-12-15T04', 'A', 'e', 'external', 1), // 11 PM on the 14th in Toronto: today
];
const data = { today: '2026-12-14', rows, before: ['A'] };

describe('MCP overview figures', () => {
  it('reads twice the longest period, so any picked period and the one before it fit', () => {
    expect(MCP_OVERVIEW_READ_DAYS).toBe(MCP_OVERVIEW_DAYS * 2);
  });
  it('puts an hour on its Toronto day', () => {
    expect(overviewRowDay({ hour: '2026-12-11T04' })).toBe('2026-12-10');
    expect(overviewRowDay({ hour: '2026-12-11T05' })).toBe('2026-12-11');
  });
  it('counts links, questions, calls, calls per question and returning links for External', () => {
    const f = overviewFigures(data, ['external']);
    expect(f.days).toBe(MCP_OVERVIEW_DAYS);
    // A came before the read; B had calls in the period before.
    expect(f.main).toEqual({ links: 2, questions: 3, calls: 9, perQuestion: 3, returning: 2 });
    expect(f.previous).toEqual({ links: 1, questions: 1, calls: 4, perQuestion: 4, returning: 0 });
  });
  it('counts the picked period and the same length before it, whatever days are picked', () => {
    const f = overviewFigures(data, ['external'], 7);
    expect(f.days).toBe(7);
    // The last 7 days (Dec 8-14): only A's calls, three questions on Dec 10 and 14; A came before the read.
    expect(f.main).toEqual({ links: 1, questions: 3, calls: 7, perQuestion: 7 / 3, returning: 1 });
    expect(f.previous).toEqual({ links: 0, questions: 0, calls: 0, perQuestion: 0, returning: 0 });
    const fourteen = overviewFigures(data, ['external'], 14);
    expect(fourteen.main).toEqual({ links: 1, questions: 3, calls: 7, perQuestion: 7 / 3, returning: 1 });
  });
  it('a link that came back inside the period counts as returning, so 28 days never shows fewer than 14', () => {
    const came = [row('2026-11-30T12', 'D', 'a', 'external', 1), row('2026-12-10T12', 'D', 'b', 'external', 1), row('2026-12-10T13', 'E', 'c', 'external', 2)];
    const f = overviewFigures({ today: '2026-12-14', rows: came, before: [] }, ['external']);
    expect([f.main.returning, overviewFigures({ today: '2026-12-14', rows: came, before: [] }, ['external'], 14).main.returning]).toEqual([1, 1]); // E only called on one day
  });
  it('joins the links and adds up the counts across the tags picked', () => {
    const f = overviewFigures(data, ['external', 'internal']);
    expect(f.main).toEqual({ links: 3, questions: 4, calls: 14, perQuestion: 14 / 4, returning: 2 });
    expect(overviewFigures(data, ['internal']).main).toEqual({ links: 1, questions: 1, calls: 5, perQuestion: 5, returning: 0 });
    expect(overviewFigures(data, ['automation']).main).toEqual({ links: 0, questions: 0, calls: 0, perQuestion: 0, returning: 0 });
  });
  it('counts a question within each tag set, as the usage chart adds its tag sets', () => {
    const two = { today: '2026-12-14', before: [], rows: [row('2026-12-10T15', 'A', 'x', 'external', 1), row('2026-12-10T15', 'C', 'x', 'internal', 1)] };
    expect(overviewFigures(two, ['external', 'internal']).main.questions).toBe(2);
  });
  it('counts rows without tags (a server before the split) whatever is picked', () => {
    const old = { today: '2026-12-14', before: [], rows: [row('2026-12-10T15', 'A', 'x', null, 2)] };
    expect(overviewFigures(old, ['automation']).main).toEqual({ links: 1, questions: 1, calls: 2, perQuestion: 2, returning: 0 });
  });

  it("a tile's bars are its own days, oldest first, and calls add up to its figure (CIV-6255)", () => {
    for (const days of [7, 14, 28]) {
      const daily = overviewDaily(data, ['external'], days);
      expect([daily.length, daily.at(-1)!.date]).toEqual([days, data.today]);
      const { main } = overviewFigures(data, ['external'], days);
      expect([daily.reduce((n, d) => n + d.calls, 0), daily.reduce((n, d) => n + d.questions, 0)]).toEqual([main.calls, main.questions]);
    }
  });
});
