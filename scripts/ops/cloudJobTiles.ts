/**
 * CIV-7571: whether a cloud job's map pictures will have streets behind the routes. null when they will; otherwise why not.
 * Asks for one tile the way the map does. CARTO answers a refused key with a watermark tile, which carto-tiles.ts marks no-store.
 */
export async function missingStreets(tiles: (request: Request) => Promise<Response>): Promise<string | null> {
  try {
    const answer = await tiles(new Request('http://127.0.0.1/api/carto-tiles?style=light_all&z=0&x=0&y=0'));
    if (answer.status !== 200) return `${answer.status} ${(await answer.text()).slice(0, 100)}`.trim();
    return /no-store/.test(answer.headers.get('cache-control') ?? '') ? 'CARTO refused the key' : null;
  } catch {
    return 'CARTO did not answer';   // never the error itself, which can hold the address, and so the key
  }
}
