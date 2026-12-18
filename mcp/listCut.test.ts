/**
 * The one list cut every MCP tool shares (cutList in listCut.ts, re-exported by toolHelpers.ts): the rows, the total, the shown count, whether
 * anything was left out and ties at the cut. A guard keeps tool and atlasData files from slicing a result list by hand; the only
 * `.slice(0, …)` lines left there cut text (a date, the words typed), never a result list.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { cutList } from './toolHelpers';

const row = (v: number) => ({ v });

describe('cutList', () => {
  it('cuts to the limit and says what was left out', () => {
    const cut = cutList([1, 2, 3, 4, 5], 2);
    expect(cut.rows).toEqual([1, 2]);
    expect(cut.total).toBe(5);
    expect(cut.shown).toBe(2);
    expect(cut.leftOut).toBe(3);
    expect(cut.truncated).toBe(true);
    expect(cut.tiedAtCut).toEqual([]);
  });
  it('an exact fit and an empty list are not truncated', () => {
    expect(cutList([1, 2], 2)).toMatchObject({ rows: [1, 2], total: 2, shown: 2, leftOut: 0, truncated: false });
    expect(cutList([], 3)).toMatchObject({ rows: [], total: 0, shown: 0, leftOut: 0, truncated: false, tiedAtCut: [] });
    expect(cutList([1, 2], 0)).toMatchObject({ rows: [], shown: 0, leftOut: 2, truncated: true, tiedAtCut: [] });
  });
  it('names ties at the cut by the order value, and none at a group boundary', () => {
    const list = [5, 5, 3, 3, 3, 1].map(row);
    expect(cutList(list, 3, x => x.v).tiedAtCut).toEqual([row(3), row(3)]);
    expect(cutList(list, 2, x => x.v).tiedAtCut).toEqual([]);
    expect(cutList(list, 6, x => x.v).tiedAtCut).toEqual([]);
    expect(cutList(list, 3).tiedAtCut).toEqual([]);
  });
  it('pages by offset, with nothing left out past the end', () => {
    expect(cutList([1, 2, 3, 4, 5], 2, undefined, 3)).toMatchObject({ rows: [4, 5], shown: 2, leftOut: 0, truncated: false });
    expect(cutList([1, 2, 3, 4, 5], 2, undefined, 2)).toMatchObject({ rows: [3, 4], shown: 2, leftOut: 1, truncated: true });
    expect(cutList([1, 2], 2, undefined, 5)).toMatchObject({ rows: [], shown: 0, leftOut: 0, truncated: false });
  });
});

/** The tool-layer files: the handlers and the mcp helpers that build their answer lists, plus every atlasData/ source file. */
const TOOL_FILES = [
  'tools.ts', 'coverageTools.ts', 'speedTools.ts', 'liveNowTools.ts', 'onDemandTools.ts', 'transferTools.ts',
  'tripTools.ts', 'findRouteList.ts', 'tripData.ts', 'regionTotals.ts', 'scheduleChangesTools.ts',
  'routeSpanTools.ts', 'historyTools.ts', 'agencyLists.ts', 'liveTools.ts', 'nightTools.ts', 'docsTools.ts', 'serverTools.ts',
  ...readdirSync(join(import.meta.dirname, 'atlasData')).filter(f => /\.ts$/.test(f) && !/\.test\.ts$/.test(f)).map(f => `atlasData/${f}`),
];
/** `.slice(0, …)` lines that cut text, not a list: splitting the words typed, a date's year, and all-but-last for a sentence. */
const TEXT_SLICES: Record<string, string[]> = {
  'tools.ts': ['words.slice(0, k)', 'typed.slice(0, k)'],
  'tripTools.ts': ['named.slice(0, -1)'],
  'scheduleChangesTools.ts': ['afterYmd.slice(0, 4)', 'ymd.slice(0, 4)'],
  'routeSpanTools.ts': ['d.slice(0, 4)'],
  'atlasData/history.ts': ['toISOString().slice(0, 7)', 'lastRefreshedAt?.slice(0, 7)', 'lastFeedExpiry.slice(0, 4)', 'todayIso.slice(0, 4)'],
  'atlasData/historyDates.ts': ['asked.ymd.slice(0, 4)'],
  'atlasData/stopsNear.ts': ['parts.slice(0, end)', 'split[0].slice(0, end)'],
};

describe('no tool slices a result list by itself', () => {
  const texts = Object.fromEntries(TOOL_FILES.map(f => [f, readFileSync(join(import.meta.dirname, f), 'utf8')]));
  it('reads the tool files, which cut through cutList', () => {
    expect(texts['tools.ts']).toContain('cutList(');
    expect(texts['speedTools.ts']).toContain('cutList(');
    expect(texts['atlasData/stopsNear.ts']).toContain('cutList(');
    expect(texts['atlasData/catalog.ts']).toContain('cutList(');
  });
  it('no `.slice(0, …)` or `.slice(from, …)` cuts a list outside the text slices named here', () => {
    const offenders: string[] = [];
    for (const f of TOOL_FILES) {
      texts[f].split('\n').forEach((line, i) => {
        if (!/\.slice\((?:0|from),/.test(line)) return;
        if ((TEXT_SLICES[f] ?? []).some(s => line.includes(s))) return;
        offenders.push(`${f}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders).toEqual([]);
  });
  it('agenciesNearAnswer does not redeclare its place argument as its cut', () => {
    expect(texts['tools.ts']).not.toMatch(/const near = cutList\(/);
  });
  it('every named text slice is still there, so this list only shrinks', () => {
    for (const [f, snippets] of Object.entries(TEXT_SLICES)) for (const s of snippets) expect(texts[f], `${f}: ${s}`).toContain(s);
  });
});
