/**
 * #1074: the fall-off story's data file (falloff-story.json, in the Atlas-Editorial checkout's story folder, CIV-5082) from the study's CSV (_reports/1074/falloff.csv,
 * written by _reports/1074/falloff.ts from a release's agency files). Rerun both to refresh the story:
 *   npx tsx scripts/research/buildFalloffStory.ts _reports/1074/falloff.csv release-mwr8hzof 2026-11-22
 * The totals count every agency, weighted by route-km. The per-agency rows keep agencies of at least MIN_KM route-km, and
 * leave out the agencies whose terms bar sharing their data (shared/rules/redistribution.ts), which stay in the totals.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { editorialDir } from '../editorialDrafts';
import { countryForRegion } from '../../shared/regionCountry';
import { mayRedistribute } from '../../shared/rules/redistribution';
import { parseCsv } from '../../pipeline/parseGtfs';

export const MIN_KM = 50;
/** The story's line for "frequent in the morning" (the story's falloffData.ts reads it from the data file). */
export const FREQUENT_MORNING_MIN = 10;

/** The falloff CSV through the shared parser (CIV-5850: a quoted comma, doubled quote or newline in an agency name stays in its field). */
export function parseFalloffCsv(text: string): Record<string, string>[] {
  return parseCsv<Record<string, string>>(text);
}

const num = (v: string) => (v === '' ? 0 : Number(v));
const one = (n: number) => Math.round(n * 10) / 10;

/** Route-km-weighted shares of a set of agencies at each time of the week. */
function shares(set: Record<string, string>[]) {
  const km = set.reduce((s, r) => s + num(r.route_km), 0);
  const at = (col: string) => one(set.reduce((s, r) => s + num(r[col]) * num(r.route_km), 0) / km);
  return { agencies: set.length, routeKm: Math.round(km), routes: set.reduce((s, r) => s + num(r.routes), 0), weekdayMorning: at('am_pct'), weekdayMidday: at('weekday_midday_pct'), saturdayMidday: at('sat_midday_pct'), sundayEvening: at('sun_eve_pct') };
}

function main() {
  const [csvPath, release, date] = process.argv.slice(2);
  if (!csvPath || !release || !date) throw new Error('usage: buildFalloffStory.ts <falloff.csv> <release id> <YYYY-MM-DD>');
  const rows = parseFalloffCsv(readFileSync(csvPath, 'utf8'));

  const countries = ['Canada', 'United States'].map(country => ({ country, ...shares(rows.filter(r => countryForRegion(r.region) === country)) }));
  const agencies = rows
    .filter(r => num(r.route_km) >= MIN_KM && mayRedistribute(r.slug, 'public'))
    .map(r => ({ slug: r.slug, name: r.name, region: r.region, routeKm: one(num(r.route_km)), weekdayMorning: num(r.am_pct), sundayEvening: num(r.sun_eve_pct), hasSunday: r.has_sunday === 'true' }));
  const sized = rows.filter(r => num(r.route_km) >= MIN_KM);
  /** The Greater Toronto and Hamilton Area's agencies, in the outline's order (a place, not a list of live agencies: kept in
   * the data file so the page types no slugs, as the one-live-agency-list guard asks). */
  const GTHA = ['ttc', 'miway', 'brampton', 'hamilton', 'yrt', 'burlington', 'oakville', 'go', 'drt'];
  for (const slug of GTHA) if (!agencies.some(a => a.slug === slug)) throw new Error(`No ${slug} of at least ${MIN_KM} route-km`);
  const out = {
    release, date, minKm: MIN_KM, frequentMorningMin: FREQUENT_MORNING_MIN,
    all: shares(rows),
    countries,
    /** Agencies of at least MIN_KM route-km, and how many of them run no Sunday service (every one counted). */
    sized: {
      agencies: sized.length,
      noSunday: sized.filter(r => r.has_sunday !== 'true').length,
      /** At least FREQUENT_MORNING_MIN% frequent on a weekday morning, with nothing frequent on Sunday evening. */
      noneOnSundayEvening: sized.filter(r => num(r.am_pct) >= FREQUENT_MORNING_MIN && num(r.sun_eve_pct) === 0).length,
    },
    agencies,
    gtha: GTHA,
  };
  // CIV-5082: the story is a draft in Atlas-Editorial, so its data file is written there.
  writeFileSync(join(editorialDir(), 'site/stories/weekday-to-sunday/falloff-story.json'), `${JSON.stringify(out, null, 1)}\n`);
  console.log(`${agencies.length} agencies kept; all ${out.all.weekdayMorning}% to ${out.all.sundayEvening}%`);
}

if (process.argv[1] && resolve(process.argv[1]).endsWith('buildFalloffStory.ts')) main();
