/**
 * Reprocess targets and command-line checks (CIV-5611: split out of archiveSelection.ts, unchanged): which agencies
 * reprocess-derived-artifacts picks up, and the --include-*, --skip-slug and country-launch argument rules.
 */
import { COUNTRY_LAUNCH_FLAG, isCountryLaunchBlocked, resolveAgencyCountry, type AgencyCountrySource } from './countryLaunchGate.js';
import { agencyInPublicRelease, type ShowsEntry } from '../shared/agencyShows.js';

/** A skipped row's reason for an agency the site doesn't show: the dry-run report leaves these out of what it didn't compare (CIV-7101). */
export const NOT_ON_SITE_REASON = 'not production-visible or no refresh marker';

export interface ReprocessCandidate extends ShowsEntry {
  pmtilesPending?: boolean;
  lastFeedExpiry?: string | null;
  lastRefreshedAt?: string | null;
}

/**
 * Whether reprocess-derived-artifacts picks up an agency. Hidden agencies are
 * skipped by default; includeHidden (only allowed together with --only-slug)
 * lets a named hidden agency be corrected in R2 while it stays hidden. Staged
 * and pmtilesPending agencies are never picked up. A never-refreshed agency (no
 * expiry or refresh marker) is skipped too, unless includeUnrefreshed: CIV-4317,
 * a dry run's feed-switch step builds an agency the change adds (only with
 * --only-slug, never with --write; see includeUnrefreshedArgError).
 */
export function isReprocessTarget(agency: ReprocessCandidate, options: { includeHidden?: boolean; includeUnrefreshed?: boolean } = {}): boolean {
  return !agency.pmtilesPending
    && (agencyInPublicRelease(agency) || options.includeHidden === true)
    && !agency.staged
    && (!!agency.lastFeedExpiry || !!agency.lastRefreshedAt || options.includeUnrefreshed === true);
}

/**
 * CIV-4317: --include-unrefreshed is for dry runs of agencies named explicitly. A never-refreshed agency has no live
 * data for reprocess to correct, so writing it would skip process's first-publish path.
 */
export function includeUnrefreshedArgError(includeUnrefreshed: boolean, onlySlugs: string[], write: boolean): string | null {
  if (!includeUnrefreshed) return null;
  if (onlySlugs.length === 0) return '--include-unrefreshed requires --only-slug <slug> (it only applies to agencies named explicitly)';
  if (write) return '--include-unrefreshed is dry-run only: it never runs with --write';
  return null;
}

/**
 * CIV-4317: the release gate's missing-live rule for a reprocess. An agency a change adds has no live artifacts, so a dry
 * run with --include-unrefreshed (named agencies only, never --write) has nothing to check a drop against and builds it;
 * every other reprocess still refuses an agency whose live artifacts cannot be read.
 */
export function reprocessAllowsMissingLive(includeUnrefreshed: boolean, write: boolean): boolean {
  return includeUnrefreshed && !write;
}

/**
 * Reprocess --write skips an agency in a country with zero production-visible
 * agencies (the same rule as process/refresh, #668), unless
 * --i-am-launching-country was passed. Dry runs (no --write) are unaffected.
 */
export function reprocessCountryLaunchSkip(
  agency: AgencyCountrySource,
  registry: AgencyCountrySource[],
  options: { write: boolean; forceLaunch: boolean },
): string | null {
  if (!options.write || options.forceLaunch) return null;
  const country = resolveAgencyCountry(agency);
  return isCountryLaunchBlocked(country, registry)
    ? `unlaunched country: ${country} has no production-visible agencies (pass ${COUNTRY_LAUNCH_FLAG} after explicit maintainer approval)`
    : null;
}

/** --include-hidden must name its agencies, so a full run can never pull in every hidden slug. */
export function includeHiddenArgError(includeHidden: boolean, onlySlugs: string[]): string | null {
  return includeHidden && onlySlugs.length === 0
    ? '--include-hidden requires --only-slug <slug> (it only applies to agencies named explicitly)'
    : null;
}

export const SKIP_SLUG_FLAG = '--skip-slug';
export const SKIP_SLUG_REASON = `skipped by ${SKIP_SLUG_FLAG}; live data left as is`;

/** Every `--skip-slug <slug>` / `--skip-slug=<slug>` value (repeatable), with errors for a missing value. */
export function parseSkipSlugs(argv: string[]): { slugs: string[]; errors: string[] } {
  const slugs: string[] = [];
  const errors: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    let value: string | undefined;
    if (arg === SKIP_SLUG_FLAG) value = argv[++i];
    else if (arg.startsWith(`${SKIP_SLUG_FLAG}=`)) value = arg.slice(SKIP_SLUG_FLAG.length + 1);
    else continue;
    if (!value || value.startsWith('-')) {
      errors.push(`${SKIP_SLUG_FLAG} expects an agency slug, got "${value ?? ''}"`);
      if (value?.startsWith('-')) i--;
      continue;
    }
    if (!slugs.includes(value)) slugs.push(value);
  }
  return { slugs, errors };
}

/** A skipped slug must exist and must not also be named with --only-slug. */
export function skipSlugArgErrors(skipSlugs: string[], onlySlugs: string[], knownSlugs: Iterable<string>): string[] {
  const known = new Set(knownSlugs);
  return skipSlugs.flatMap(slug => [
    ...(known.has(slug) ? [] : [`${SKIP_SLUG_FLAG} ${slug}: unknown agency`]),
    ...(onlySlugs.includes(slug) ? [`${slug} is named by both --only-slug and ${SKIP_SLUG_FLAG}`] : []),
  ]);
}

/**
 * Split the selected agencies into reprocess targets and --skip-slug rows. A
 * skipped agency is never processed, so it has no local output and is not a
 * gate candidate: like a refused agency, it keeps its live artifacts, the
 * gate and the PMTiles build read its live data, and it cannot raise a flag.
 */
export function partitionSkippedSlugs<T extends { slug: string }>(
  selected: T[],
  skipSlugs: string[],
): { kept: T[]; skipped: Array<{ slug: string; status: 'skipped'; reason: string }> } {
  const skip = new Set(skipSlugs);
  return {
    kept: selected.filter(agency => !skip.has(agency.slug)),
    skipped: selected.filter(agency => skip.has(agency.slug)).map(agency => ({ slug: agency.slug, status: 'skipped' as const, reason: SKIP_SLUG_REASON })),
  };
}
