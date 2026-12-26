import { requestUrl, type ApiRequest, type ReadData } from '../shared/request.js';
import type { ApiResponse } from '../shared/http.js';
import { frameLines, renderLinesPng } from '../shared/shareImage.js';
import { isCompatibleDataRelease, dataReleasePmtilesUrl, type DataRelease } from '../src/lib/dataRelease.js';
import { DEFAULT_R2_PUBLIC_URL, RELEASE_POINTER_KEY } from '../shared/rules/paths.js';
import { DEFAULT_SHARE_IMAGE, shareCityForPoint, shareImageForCity, sharePointFromQuery } from '../shared/sharePreview.js';

/**
 * The link-preview picture for a shared map link's exact spot (CIV-1393): Atlas's frequency lines around it, drawn
 * from the published map tiles. Only preview bots fetch it (share-preview names it), once per rounded spot: the
 * picture is cached at the edge for a day. Where Atlas has no lines in the frame, or anything fails, it sends the
 * bot to the nearest city's ready-made picture instead of a blank one.
 */
export const SHARE_IMAGE_CACHE = 'public, max-age=3600, s-maxage=86400, stale-while-revalidate=604800';
const FALLBACK_CACHE = 'public, max-age=300, s-maxage=300';

function fallback(res: ApiResponse, lat?: number, lon?: number): void {
  const city = lat !== undefined && lon !== undefined ? shareCityForPoint(lat, lon) : null;
  res.statusCode = 302;
  res.setHeader('Location', (city ? shareImageForCity(city) : DEFAULT_SHARE_IMAGE).path);
  res.setHeader('Cache-Control', FALLBACK_CACHE);
  res.end();
}

/**
 * The live release, read anew for each picture (a drawn one is kept for a day). The app's own reader keeps its first answer,
 * a failed one included, for as long as the page is open; here that was every later picture the same server drew.
 */
async function liveRelease(read: ReadData): Promise<DataRelease | null> {
  const ask = async () => {
    const res = await read(`${DEFAULT_R2_PUBLIC_URL}/${RELEASE_POINTER_KEY}`);
    if (!res.ok) throw new Error(`release pointer HTTP ${res.status}`);
    return (await res.json()) as Partial<DataRelease>;
  };
  // One more try, as the app's reader makes, so a single blip doesn't cost the picture.
  const value = await ask().catch(ask);
  return isCompatibleDataRelease(value) ? value : null;
}

export default async function handler(req: ApiRequest, res: ApiResponse): Promise<void> {
  const url = requestUrl(req);
  const point = sharePointFromQuery(url.searchParams);
  if (!point) return fallback(res);
  const lat = Number(point.lat), lon = Number(point.lon);
  try {
    const read: ReadData = req.readData ?? fetch;
    const release = await liveRelease(read);
    const archive = dataReleasePmtilesUrl(release, 'detail', true);
    if (!release || !archive) return fallback(res, lat, lon);
    const lines = await frameLines(archive, lat, lon, read);
    if (lines.length === 0) return fallback(res, lat, lon);
    const png = renderLinesPng(lines);
    res.statusCode = 200;
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', SHARE_IMAGE_CACHE);
    res.end(png);
  } catch (error) {
    console.error(`share picture not drawn: ${error instanceof Error ? error.message : String(error)}`);
    fallback(res, lat, lon);
  }
}
