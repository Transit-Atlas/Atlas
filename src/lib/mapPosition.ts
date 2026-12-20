/**
 * #1519: an address with the map view's lat and lon left out. After "locate me" the view is the
 * visitor's own position, so the feedback email and problem reports, which the visitor sees and sends, get the address
 * without them. The zoom and everything else stay. Visit counters get less: analyticsAddress (CIV-6328).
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
