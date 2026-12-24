/**
 * frequent_coverage (CIV-2079): the share of a metro's people within a 10-minute walk of a route running every 15 or
 * every 30 min, served as a dated, cited table (Ryan's condition, 2026-11-21): the figures the frequent-service city
 * chart shows, from frequent-coverage-metros.json (Ryan-approved coverage run, its ID, date and rule in `source`),
 * never worked out here. CIV-2013: the file holds one run per weekday window; the tool serves the chart's default window
 * (the first, 7 AM–7 PM) and names it.
 */
import coverageFile from '../shared/data/frequent-coverage-metros.json';
import { timeRange } from '../shared/timeText';
import { stopMatchText } from '../shared/stopNameText';
import { decimalText } from '../shared/numberText';
import type { Args } from './toolHelpers';
// From listCut itself, not toolHelpers: toolHelpers reads toolDefs, which reads this file's hours, so that path is a cycle.
import { cutList } from './listCut.js';
import { MCP_ANSWER_NOTES } from './answerNotes';

const coverageMetros = coverageFile.windows[0];
/** #1710 (D6): metros listed for one name; more say how many. */
const COVERAGE_METROS_SHOWN = 5;
/** #2282: the weekday hours the served run reads (7 AM–7 PM), from the file, for the answer and the tool's description. */
export const COVERAGE_WEEKDAY_HOURS = timeRange(coverageMetros.start, coverageMetros.end);
const COUNTRY_LABEL: Record<string, string> = { canada: 'Canada', us: 'United States' };
const percent = (share: number) => `${decimalText(share * 100, 1)}%`;
const countryOf = (q: string) => coverageMetros.countries.find(c => [c.country, COUNTRY_LABEL[c.country]].some(n => stopMatchText(n) === stopMatchText(q)) || (c.country === 'us' && /^(usa|u\.?s\.?|united states of america)$/i.test(q.trim())));

const SOURCE = {
  // The run's date, as the file's source gives it (the chart's frequentServiceCoverageUpdated is the same date).
  figuresAsOf: /\d{4}-\d{2}-\d{2}/.exec(coverageMetros.run)?.[0] ?? null,
  run: coverageMetros.run,
  weekdayHours: COVERAGE_WEEKDAY_HOURS,
  rule: coverageFile.source.rule,
  whichMetrosNote: coverageFile.source.metros,
};

export const coverageHandlers: Record<string, (args: Args) => unknown | Promise<unknown>> = {
  frequent_coverage: async ({ city, country }) => {
    const q = String(city ?? '').trim();
    const row = (m: (typeof coverageMetros.countries)[number]['metros'][number], c: string) => ({
      metro: m.name, country: COUNTRY_LABEL[c] ?? c, population: m.population,
      withinWalkOfEvery15: percent(m.fifteenMinute), withinWalkOfEvery30: percent(m.thirtyMinute),
    });
    const countryRow = (c: (typeof coverageMetros.countries)[number]) => ({ country: COUNTRY_LABEL[c.country], withinWalkOfEvery15: percent(c.fifteenMinute), withinWalkOfEvery30: percent(c.thirtyMinute), metrosCounted: c.metroCount, metrosListed: c.metros.length, metros: c.metros.map(m => row(m, c.country)) });
    if (!q) {
      const list = country != null ? [countryOf(String(country))].filter(Boolean) : coverageMetros.countries;
      if (!list.length) return { country, metros: [], note: MCP_ANSWER_NOTES.coverageCountries(COUNTRY_LABEL), source: SOURCE };
      return {
        countries: list.map(c => countryRow(c!)),
        note: MCP_ANSWER_NOTES.coverageRun, qualityNote: MCP_ANSWER_NOTES.coverageNotQuality, countsNote: MCP_ANSWER_NOTES.coverageCounts,
        source: SOURCE,
      };
    }
    const want = stopMatchText(q);
    const hits = coverageMetros.countries.flatMap(c => c.metros.filter(m => [m.name, m.runName].some(n => stopMatchText(n).split(/[–-]/).some(part => part.trim() === want) || stopMatchText(n) === want || stopMatchText(n).includes(want))).map(m => row(m, c.country)));
    if (!hits.length) {
      return { city: q, metros: [], metrosInTable: coverageMetros.countries.map(c => ({ country: COUNTRY_LABEL[c.country], metros: c.metros.map(m => m.name) })), note: MCP_ANSWER_NOTES.noCoverage(q), source: SOURCE };
    }
    // #2328: a city's figure comes with its country's total and other metros, so a comparison doesn't rest on memory.
    const cut = cutList(hits, COVERAGE_METROS_SHOWN);
    const shownCountries = new Set(cut.rows.map(h => h.country));
    const comparison = coverageMetros.countries.filter(c => shownCountries.has(COUNTRY_LABEL[c.country])).map(countryRow);
    return { city: q, metros: cut.rows, ...(cut.truncated ? { more: MCP_ANSWER_NOTES.moreLeftOut(cut.leftOut, 'metros matching that name', 'ask with more of the name') } : {}), ...(comparison.length ? { comparison } : {}), note: MCP_ANSWER_NOTES.coverageRun, qualityNote: MCP_ANSWER_NOTES.coverageNotQuality, countsNote: MCP_ANSWER_NOTES.coverageCounts, source: SOURCE };
  },
};
