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

/** Every mcp/ and mcp/atlasData/ source file but the helper itself (CIV-6139), so a new tool file is covered without being named here. */
const sourcesIn = (dir: string) => readdirSync(join(import.meta.dirname, dir)).filter(f => /\.ts$/.test(f) && !/\.test\.ts$/.test(f));
const TOOL_FILES = [...sourcesIn('.').filter(f => f !== 'listCut.ts'), ...sourcesIn('atlasData').map(f => `atlasData/${f}`)];
/** `.slice(0, …)` lines that cut text, not a list: splitting the words typed, a date's year or day, a short commit hash, all-but-last for a sentence, a file name's extension. */
const TEXT_SLICES: Record<string, string[]> = {
  'todayNotes.ts': ['+ymd.slice(0, 4)'],
  'serviceDatesFile.ts': ["digest('hex').slice(0, 12)"],
  'listAgenciesSteps.ts': ['words.slice(0, k)', 'typed.slice(0, k)'],
  'tripTools.ts': ['named.slice(0, -1)'],
  'scheduleChangesTools.ts': ['afterYmd.slice(0, 4)', 'ymd.slice(0, 4)'],
  'routeSpanTools.ts': ['d.slice(0, 4)'],
  'atlasData/commonStopNames.ts': ['words.slice(0, -1)', 'query.slice(0, comma)', 'words.slice(0, -n)'],
  'atlasData/cardLines.ts': ['said.value.slice(0, -until[0].length)', 'said.value.slice(0, -until![0].length)', 'line.value.slice(0, -arrives.length)', 'ended.value.slice(0, slower.index)'],
  'atlasData/history.ts': ['toISOString().slice(0, 7)', 'lastRefreshedAt?.slice(0, 7)', 'lastFeedExpiry.slice(0, 4)', 'todayIso.slice(0, 4)'],
  'atlasData/historyDates.ts': ['asked.ymd.slice(0, 4)'],
  'atlasData/ranking.ts': ['want.slice(0, -1)'],
  // CIV-7811: takes a line's own ending off its words, to name its last bus instead.
  'stopLongestWaits.ts': ['out[label].slice(0, -to.length)'],
  'atlasData/stopsNear.ts': ['parts.slice(0, end)', 'split[0].slice(0, end)'],
  'atlas-mcp.ts': ['questionId.trim().slice(0, 100)'],
  'call-local.ts': ['buf.slice(0, i)'],
  'devReload.ts': ['at?.slice(0, 9)'],
  'diskStore.ts': ['name.slice(0, -5)'],
  'localCallLog.ts': ['text.slice(0, MAX_ERROR)', 'call.at.slice(0, 7)'],
  'nowClock.ts': ['toISOString().slice(0, 10)'],
  'places.ts': ['q.slice(0, comma)', 'words.slice(0, -n)'],
  'releaseLivePrivate.ts': ['toISOString().slice(0, 10)'],
  'roundFiles.ts': ['name.slice(0, 10)'],
  'score-tools.ts': ['toISOString().slice(0, 10)', "f.slice(0, -'.jsonl'.length)"],
  'toolMarks.ts': ['toISOString().slice(0, 10)'],
  'testTally.ts': ["path.slice(0, -'.jsonl'.length)"],
  'toolDefs.ts': ['codeHash.slice(0, 7)', 'sha.slice(0, 7)'],
  'toolHelpers.ts': ['c.label.slice(0, i)'],
  'versionCheck.ts': ['hosted.slice(0, 7)', 'x.slice(0, 7)'],
  'weeklyReview.ts': ['c.at.slice(0, 10)', 'since.slice(0, 10)', 'q.firstAt.slice(0, 16)'],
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
  it('no file counts what a cut left out by hand; it reads the cut\'s leftOut', () => {
    const handCounts = TOOL_FILES.flatMap(f => texts[f].split('\n').flatMap((line, i) => (/\.length\s*-\s*[A-Z][A-Z0-9_]*\b/.test(line) ? [`${f}:${i + 1}: ${line.trim()}`] : [])));
    expect(handCounts).toEqual([]);
  });
  it('agenciesNearAnswer does not redeclare its place argument as its cut', () => {
    expect(texts['tools.ts']).not.toMatch(/const near = cutList\(/);
  });
  it('every named text slice is still there, so this list only shrinks', () => {
    for (const [f, snippets] of Object.entries(TEXT_SLICES)) for (const s of snippets) expect(texts[f], `${f}: ${s}`).toContain(s);
  });
});
