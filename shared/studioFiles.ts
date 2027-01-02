/**
 * Atlas Studio's buses-needed and schedule-change files in the cloud (CIV-1974): the prefix in the private Live bucket the
 * cloud rebuild uploads them under and the dev server reads them from (local-api/studioFiles.ts), and the file names
 * that belong there.
 */
export const STUDIO_FILES_PREFIX = 'studio/files/';

/** `<slug>-vehicles.json` or `<slug>-before-after.json`, a lower-case slug. */
export const isStudioFileName = (name: string): boolean => /^[a-z0-9]+(?:-[a-z0-9]+)*-(?:vehicles|before-after)\.json$/.test(name);

/**
 * CIV-7510: stored with a city's buses-needed file once both its files are done: the map timetable (lastFeedContentKey) they were made for.
 * A file without it is rebuilt by the next catch-up (scripts/studio/studio-files-behind.ts).
 */
export const STUDIO_MAP_FEED = 'map-feed';
/** Where the build leaves it beside the city's files, for the upload to send. */
export const studioMapFeedName = (slug: string) => `${slug}.${STUDIO_MAP_FEED}`;
