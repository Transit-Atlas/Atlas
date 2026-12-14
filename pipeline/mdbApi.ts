/**
 * CIV-5345: the Mobility Database API calls that backfill-mdb-history.ts, history-v2-fetch-pinned.ts and
 * find-mdb-feed.ts each typed out: the refresh-token exchange and the paged /datasets read. One copy. A caller keeps its
 * own failure message (a `MdbFailure`), so what each script prints on an HTTP error is unchanged. Imports nothing.
 */

export const MDB_API = 'https://api.mobilitydatabase.org/v1';

/** CIV-5607: the Mobility Database's file host (feed zips, latest.zip, feeds_v2.csv), next to the API origin. */
export const MDB_FILES_HOST = 'files.mobilitydatabase.org';
export const MDB_FILES_ORIGIN = `https://${MDB_FILES_HOST}`;
const MDB_FILES_HOST_RE = MDB_FILES_HOST.replace(/\./g, '\\.');
/** A dated snapshot zip, `${MDB_FILES_ORIGIN}/<id>/<id>-<n>/<id>-<n>.zip`; group 1 is the feed id. */
export const MDB_DATED_SNAPSHOT_RE = new RegExp(`^https:\\/\\/${MDB_FILES_HOST_RE}\\/([^/]+)\\/\\1-\\d+\\/\\1-\\d+\\.zip$`);
/** The mdb-NNN feed id in any file-host URL; group 1 is the id. */
export const MDB_FILES_FEED_ID_RE = new RegExp(`${MDB_FILES_HOST_RE}\\/(mdb-\\d+)\\/`);
/** The stable URL that always serves a feed's newest dataset. */
export const mdbLatestZipUrl = (feedId: string): string => `${MDB_FILES_ORIGIN}/${feedId}/latest.zip`;

/** Datasets per page of /datasets. */
const MDB_DATASETS_PAGE_SIZE = 100;

/** The message a caller throws when a response is not ok. */
type MdbFailure = (res: Response) => string | Promise<string>;

/** The MDB_REFRESH_TOKEN, or the error the scripts that read it from .env.local throw when it is missing. */
export function mdbRefreshTokenFromEnv(env: Record<string, string | undefined> = process.env): string {
  const refreshToken = env.MDB_REFRESH_TOKEN;
  if (!refreshToken) throw new Error('Missing MDB_REFRESH_TOKEN in .env.local');
  return refreshToken;
}

/** The token exchange request: POST /tokens with the refresh token as JSON. */
export function mdbTokenRequest(refreshToken: string): { url: string; init: RequestInit } {
  return {
    url: `${MDB_API}/tokens`,
    init: { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: refreshToken }) },
  };
}

/** One page of a feed's datasets: the url and the request init (bearer token). */
export function mdbDatasetsPageRequest(feedId: string, accessToken: string, offset: number): { url: string; init: RequestInit } {
  return {
    url: `${MDB_API}/gtfs_feeds/${feedId}/datasets?limit=${MDB_DATASETS_PAGE_SIZE}&offset=${offset}`,
    init: { headers: { Authorization: `Bearer ${accessToken}` } },
  };
}

/** Exchanges a refresh token for an access token. */
export async function exchangeMdbToken(refreshToken: string, failed: MdbFailure): Promise<string> {
  const { url, init } = mdbTokenRequest(refreshToken);
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(await failed(res));
  const { access_token } = await res.json() as { access_token: string };
  return access_token;
}

/** Every stored dataset of one MDB feed, page by page until a short or empty page. */
export async function fetchMdbDatasets<T>(feedId: string, accessToken: string, failed: MdbFailure): Promise<T[]> {
  const all: T[] = [];
  for (let offset = 0; ; offset += MDB_DATASETS_PAGE_SIZE) {
    const { url, init } = mdbDatasetsPageRequest(feedId, accessToken, offset);
    const res = await fetch(url, init);
    if (!res.ok) throw new Error(await failed(res));
    const page = await res.json() as T[];
    if (!Array.isArray(page) || page.length === 0) break;
    all.push(...page);
    if (page.length < MDB_DATASETS_PAGE_SIZE) break;
  }
  return all;
}
