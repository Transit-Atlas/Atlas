/**
 * CIV-4187 (Ryan, 2026-12-05: "One setting per city which shows where *all* its data shows i think"): the one place that
 * answers "does this agency show here?". An agency's config/agencies/<slug>.json says it once, in `shows`: one word for
 * everything, or an object { "default": <word>, <place>: <word>, ... }. A missing `shows` is "public" everywhere, and a
 * missing place takes the object's `default` (itself "public" when missing). Every part of Atlas reads the setting through
 * agencyShows or agencyShowsValue below; nothing else reads the config field or the generated file.
 *
 * The setting reaches this code as shared/data/agency-shows.json (only the agencies that differ from "public"), generated
 * from the configs by `npm run build:agency-index`, because the Workers bundle shared code and cannot read files.
 */
import generated from './data/agency-shows.json' with { type: 'json' };

/** What a setting can say. "preview" is the preview and beta builds; "mac" is the local dev build, the local API and the local dev MCP. */
export const SHOWS_WORDS = ['public', 'preview', 'mac', 'nowhere'] as const;
export type ShowsWord = (typeof SHOWS_WORDS)[number];

/** The places a setting can cover, each a part of Atlas that lists or answers for an agency. */
export const SHOWS_PLACES = ['map', 'agencyPages', 'history', 'night', 'liveMap', 'liveAnalysis', 'mcp', 'studio'] as const;
export type ShowsPlace = (typeof SHOWS_PLACES)[number];

export type ShowsSetting = ShowsWord | ({ default?: ShowsWord } & Partial<Record<ShowsPlace, ShowsWord>>);

/** Where the running code is: the public site, the pipeline and the hosted tools are "public"; "preview" and "mac" are the more private builds. */
export type ShowsWhere = 'public' | 'preview' | 'mac';

// Public < preview < mac: a word shows in its own tier and every more private one.
const PRIVACY: Record<ShowsWhere, number> = { public: 0, preview: 1, mac: 2 };

/** The browser's build mode (ATLAS_MODE) as a `where`: dev is the Mac, preview and beta are preview, public is public. */
const WHERE_OF_MODE: Record<'public' | 'preview' | 'beta' | 'dev', ShowsWhere> = { public: 'public', preview: 'preview', beta: 'preview', dev: 'mac' };
export const showsWhereOfMode = (mode: keyof typeof WHERE_OF_MODE): ShowsWhere => WHERE_OF_MODE[mode];

// The pipeline, GitHub Actions, the Workers and the hosted MCP never call the setter, so they stay "public". The local API and
// the local dev MCP set "mac" by importing shared/agencyShowsMac.ts before anything else.
let runningWhere: ShowsWhere = 'public';
export const setShowsWhere = (where: ShowsWhere): void => { runningWhere = where; };

const SETTINGS = (generated as { byAgency: Record<string, ShowsSetting> }).byAgency;

const wordOf = (setting: ShowsSetting | undefined, place: ShowsPlace): ShowsWord => {
  if (setting === undefined) return 'public';
  if (typeof setting === 'string') return setting;
  return setting[place] ?? setting.default ?? 'public';
};

/** The word an agency's setting gives a place (for the Status page); "public" when the agency has no setting. */
export function agencyShowsValue(slug: string, place: ShowsPlace): ShowsWord {
  return wordOf(SETTINGS[slug], place);
}

/** The slugs whose setting gives a place this word (the AI Assistant page's count), in config order. */
export const agencySlugsWithValue = (place: ShowsPlace, word: ShowsWord): string[] =>
  Object.keys(SETTINGS).filter(slug => wordOf(SETTINGS[slug], place) === word);

const shownIn = (word: ShowsWord, where: ShowsWhere): boolean => word !== 'nowhere' && PRIVACY[where] >= PRIVACY[word];

/** Whether the agency shows in this place where the code runs (`where`, defaulting to how this process runs). */
export function agencyShows(slug: string, place: ShowsPlace, where: ShowsWhere = runningWhere): boolean {
  return shownIn(agencyShowsValue(slug, place), where);
}

/**
 * An agency record that may carry its own setting: a config or registry entry (`shows` is the config's own field), an entry
 * the app builds itself (a standalone on-demand service carries `shows: "preview"` until it launches), or a test fixture.
 * A record without `shows` takes the setting its slug has in the generated file. A staged agency (the refresh's
 * "not live yet" status) shows nowhere.
 */
export interface ShowsEntry { slug?: string; shows?: ShowsSetting; staged?: boolean }

export function agencyShowsValueOf(entry: ShowsEntry, place: ShowsPlace): ShowsWord {
  if (entry.staged) return 'nowhere';
  if (entry.shows !== undefined) return wordOf(entry.shows, place);
  return entry.slug === undefined ? 'public' : agencyShowsValue(entry.slug, place);
}

export function agencyShowsOf(entry: ShowsEntry, place: ShowsPlace, where: ShowsWhere = runningWhere): boolean {
  return shownIn(agencyShowsValueOf(entry, place), where);
}

/** The public site's answer for a record, for the pipeline, audits and build scripts (which always read as "public"). */
export const agencyShowsPublicly = (entry: ShowsEntry, place: ShowsPlace = 'map'): boolean => agencyShowsOf(entry, place, 'public');

/**
 * CIV-5958 (#1855): whether the public data release holds the agency's route files (its route file, day files and stretches).
 * The release is built from the agencies the public map shows (reprocess picks its targets by this test), and an
 * on-demand-only service is a boundary with no route files. Anything else asked of the release is a 404.
 */
export const agencyInPublicRelease = (entry: ShowsEntry & { onDemandOnly?: boolean }): boolean =>
  !entry.onDemandOnly && agencyShowsPublicly(entry);

/** An agency that only the preview and beta builds show (read from the map place): they load its data from the beta bucket and add the rollout notice. */
export const agencyPreviewOnly = (entry: ShowsEntry): boolean => agencyShowsValueOf(entry, 'map') === 'preview';

/** Where the agency pages and prerender read the setting: a beta, preview or dev build lists what the beta site lists ("preview"), the public build what the public site lists. */
export const agencyPagesWhere = (betaBuild: boolean): ShowsWhere => (betaBuild ? 'preview' : 'public');
