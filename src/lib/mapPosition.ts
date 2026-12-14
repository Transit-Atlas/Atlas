/**
 * #1519: an address with the map view's lat and lon left out. After "locate me" the view is the
 * visitor's own position, so page analytics (Google's page_location, Vercel's url, Umami) and the feedback
 * email get the address without them. The zoom and everything else stay.
 */
export function withoutMapPosition(href: string): string {
  try {
    const u = new URL(href);
    u.searchParams.delete('lat');
    u.searchParams.delete('lon');
    return u.toString();
  } catch {
    return href;
  }
}
