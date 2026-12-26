/** Countries whose visitors are asked before Google Analytics counts them: the EU, Iceland, Liechtenstein, Norway, the UK and Switzerland. */
export const ASK_FIRST_COUNTRIES: ReadonlySet<string> = new Set(['AT','BE','BG','HR','CY','CZ','DK','EE','FI','FR','DE','GR','HU','IE','IT','LV','LT','LU','MT','NL','PL','PT','RO','SK','SI','ES','SE','IS','LI','NO','GB','CH']);

/**
 * The visitor's country. CIV-7306: Cloudflare's comes first, since while www passes through Cloudflare to Vercel, Vercel places
 * the visitor where Cloudflare's own machine is. A request sent straight to Vercel can carry a made-up Cloudflare header, so when
 * either names a country that has to be asked first, that one is the answer: no header can talk its way out of being asked.
 */
export function privacyRegionResponse(request: Request): Response {
  const [cloudflare, vercel] = ['cf-ipcountry', 'x-vercel-ip-country']
    .map(name => (request.headers.get(name) ?? '').toUpperCase())
    .map(country => (/^[A-Z]{2}$/.test(country) && country !== 'XX' ? country : null));
  const country = [cloudflare, vercel].find(c => c && ASK_FIRST_COUNTRIES.has(c)) ?? cloudflare ?? vercel ?? 'XX';

  return Response.json(
    { country },
    // The visitor's own browser may keep it a day (CIV-977): repeat visits skip the function. Never a shared cache.
    { headers: { 'Cache-Control': 'private, max-age=86400' } },
  );
}
