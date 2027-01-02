/**
 * CIV-5525 (Atlas-Internal#1716): Ryan reported twice that Gemini printed the MCP's field names ("waitMinutes: 10"). The
 * pinned answers don't reach every sentence (plainAnswerText-5525.test.ts), so this reads the source: no text an answer can
 * carry holds a field name (a camelCase word). NOTES_LEFT names the how-to-read notes that still do; it only gets shorter.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const CAMEL = /\b[a-z]+[A-Z][A-Za-z]*\b/g;
/** Not answer text: the tools' instructions to the AI, and the build and release scripts' own messages. */
const NOT_ANSWERS = new Set(['toolDefs.ts', 'docsMethodsRender.ts', 'releaseMcpFiles.ts', 'splitRelease.ts', 'atlasData/state.ts', 'buildIndex.ts']);

/** Each sentence in a source file with a field name in it, as "<the key or constant it is written under>: <field names>". */
function fieldNamesInText(source: string): string[] {
  const found = new Map<string, Set<string>>();
  const visit = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) {
      const names = /\s/.test(node.text) ? node.text.match(CAMEL) ?? [] : [];
      if (names.length) {
        let at: ts.Node = node;
        while (at.parent && !ts.isPropertyAssignment(at) && !ts.isVariableDeclaration(at) && !ts.isFunctionDeclaration(at)) at = at.parent;
        const key = (at as { name?: ts.Node }).name?.getText() ?? 'text';
        const set = found.get(key) ?? new Set<string>();
        names.forEach(n => set.add(n));
        found.set(key, set);
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile('x.ts', source, ts.ScriptTarget.Latest, true));
  return [...found].map(([key, names]) => `${key}: ${[...names].join(' ')}`);
}

const NOTES_LEFT: Record<string, string[]> = {
  'answerNotes.ts': [
    'branchShared', 'branchSharedOneStop', 'branches', 'bunchingNoGaps', 'bunchingStart', 'busesByMode', 'busesHowToRead',
    'busesTargetOnSharedStretch', 'byDirectionDays', 'cardLines', 'changesAddedRemovedTrips',
    'changesAddedRemovedWhole', 'changesHowToRead', 'changesPartPeriod', 'changesPartPeriodGrade', 'changesRemovedOtherDays',
    'changesRemovedSameDay', 'changesRouteChanged', 'changesRouteSameOnMap', 'changesSameOnMapCount', 'countedAsMap', 'coverageCounts',
    'creditForOnly', 'deliveredByHourDirection', 'destinationsWithoutRow', 'directionSpans', 'historyNoClaim', 'historyToday',
    'historyTwoDates', 'km', 'lateMovedMost', 'lateStopsDays', 'lateStopsEveryPart', 'lateStopsVsRoute', 'listTotalsHowToRead',
    'liveRoutesOnly', 'loopsBackHere', 'networkHistory', 'nightLooserGrade', 'nightNotMeeting', 'nightSomeTripsOnly',
    'nightWithoutRegularOvernight', 'noCardRowHere', 'noCardRowsHere', 'noCoverage', 'noneMeeting', 'onlyNightRoutes',
    'rankHowToRead', 'rankNoFigureInPeriod', 'rankPlacesPast', 'rankRoutesListed', 'rankRowNoFigure',
    'rankTiedAtCutoff', 'routeNameTie', 'routeNotAtStop',
    'routesWithNoTimes', 'runsAllNight', 'saturdays', 'scheduleFirst', 'shorterTripsFirst', 'shorterTripsFirstRow',
    'shownSlower', 'someTripsOnly', 'spanWithoutAllNight', 'speedRoutesOnly', 'speedSlowestShown', 'speedStretchRows',
    'startsAfterAllNight', 'stopNightBefore', 'stopSideSpan', 'stopsInOrder', 'sundays', 'transferLeftOut', 'transferOwnStops',
    'transferReading', 'transferRouteNotHere', 'tripTime', 'typicalDelayMin', 'typicalGapMin', 'vehicleStopSources', 'vehiclesEach', 'vs',
    'within'
  ],
  'zoneNotes.ts': ['otherZonesNotListed', 'zoneHolidayNote', 'zoneLastDay'],
  'standardsNotes.ts': [
    'routeStandardsCompact', 'routeStandardsCompactPassing', 'routeStandardsPartUnread', 'routeStandardsPeriodsOnly',
    'routeStandardsSomeTripsOnly', 'routeStandardsSpanEdge', 'routeStandardsTotals'
  ],
  'atlasData/branches.ts': ['HOURLY_NOTE'],
  'liveNowTools.ts': [
    'WENT_PAST_MEANING', 'arrivals', 'bunchedNow', 'gapsNow', 'lastHalfHour', 'otherPatternStops', 'stopNames', 'stopsInOrder', 'vehicles',
    'vehiclesWhere'
  ],
  'liveTools.ts': ['cutoffs'],
  'tools.ts': ['rank_agencies'],
  'tripData.ts': ['LEAVE_TOGETHER_NOTE'],
};

describe('no text an answer can carry holds a field name (CIV-5525)', () => {
  const files = readdirSync(import.meta.dirname, { recursive: true }).map(String)
    .filter(f => f.endsWith('.ts') && !f.endsWith('.test.ts') && !f.startsWith('gate/') && !NOT_ANSWERS.has(f));

  it('finds none outside the notes still to reword, and none of those is already done', () => {
    const now = Object.fromEntries(files.map(f => [f, fieldNamesInText(readFileSync(join(import.meta.dirname, f), 'utf8')).map(l => l.split(':')[0]).sort()] as const).filter(([, keys]) => keys.length));
    expect(now).toEqual(NOTES_LEFT);
  });

  it('catches one planted in a sentence, and passes the same sentence in plain words and a field used as code', () => {
    expect(fieldNamesInText('const r = { warning: `waitMinutes (${w}) is more frequent than the list` };')).toEqual(['warning: waitMinutes']);
    expect(fieldNamesInText('const r = { meaning: "a wait of " + w + " min, read at keptAt" };')).toEqual(['meaning: keptAt']);
    expect(fieldNamesInText('const r = { warning: `The wait (${f.waitMinutes}) is more frequent than the list`, key: "waitMinutes" };')).toEqual([]);
  });
});
