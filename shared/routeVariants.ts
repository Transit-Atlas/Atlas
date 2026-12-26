import type { ShapeProperties, TimePeriod } from './cardTypes';
import { filterHeadway } from './routeReadingFields';
import { hasSharedTrunk } from './routeBranchGeometry';
import { compareRouteNumber } from './sortCompare';

/** Numeric base + optional single letter suffix: 1, 1A, 23B — the GRTC-style variant pattern. */
const BASE_RE = /^(\d{1,3})([A-Z])$/;

/** CIV-6520: the number a lettered family shares ("2" for 2, 2A and 2B), or the name itself: every route findVariantFamily can fold together has one base. */
export const variantBase = (shortName: string): string => shortName.match(BASE_RE)?.[1] ?? shortName;

/**
 * Same-agency routes whose short names match the lettered-variant shape (BASE_RE)
 * but aren't actually branches of one trunk route -- confirmed against the agency's
 * own published schedules. Keyed by `${agencySlug}::${base}`. Narrow, per-agency
 * exclusion rather than tightening BASE_RE/the matching logic itself, since this
 * heuristic is shared by every lettered-route agency (GRTC and others) and a naming
 * coincidence on one agency isn't evidence the general pattern is wrong (#294).
 *
 * This list is not a stand-in for a real geometry check pending automation -- it's the
 * permanent authority (#448). findVariantFamily also runs a geometry check (hasSharedTrunk)
 * below, but that only catches "these clearly don't share a path at all" cases. It can't
 * catch Windsor- or TheBus-style cases, where two genuinely distinct routes share a long real
 * downtown trunk (confirmed on live data: 14-50 shared stops, correct order) without being
 * branches of the same logical route -- geometry answers "do these paths overlap," not "is
 * this the same service." Keep entries here even after the geometry check exists.
 */
const EXCLUDED_VARIANT_FAMILIES = new Set<string>([
  'windsor::1', // Transway 1A and 1C are separate routes sharing only a short downtown segment
  'thebus::1', // TheBus (Honolulu) 1 and 1L are separate routes ("Kaimuki-Kalihi" vs "Hawaii Kai-Aloha Stadium Limited") -- confirmed via #303 sweep, base "1" exists on its own but that's not evidence either way (#294)
  'goraleigh::11', // GoRaleigh 11 and 11L are separate routes ("Avent Ferry" vs "Buck Jones Connector") -- confirmed via #303 sweep, same pattern as thebus::1
  'halifax::7', // 7A and 7B are clockwise/counterclockwise around the same loop, not corridor branches -- share zero real stops (confirmed against the agency's GTFS: only 2 stop overlaps, both at the terminal turning loop), so there is no valid combined-frequency figure between them (#335, #336)
  'barrie::8', // Barrie Transit 8A "RVH/Yonge" and 8B "Crosstown/Essa" are separate routes that share only their two end stops (CIV-115)
  'goraleigh::15', // GoRaleigh 15 "WakeMed" and 15L "Trawick Connector" are separate routes, the same connector pattern as goraleigh::11 (CIV-115)
  'laredo::8', // El Metro 8A "Medical Center" and 8B "Villa Del Sol / Cheyenne" share only the 9 stops leaving the transit center, then serve different corridors, like windsor::1 (CIV-115)
  'laredo::7', // El Metro 7A "LC / El Cuatro" and 7B "LC / La Drillera" share only a 1 km downtown approach to the transit center, then run to Wilhelm/Zaragoza vs Gonzalez/Pinder (CIV-115)
]);

/**
 * Single members to leave out of an otherwise real family, keyed by `${agencySlug}::${shortName}`.
 * For a route that only touches the family's branches at a terminal, where EXCLUDED_VARIANT_FAMILIES
 * would split the real branches too (CIV-115). The member itself then forms no family.
 */
const EXCLUDED_VARIANT_MEMBERS = new Set<string>([
  'thunder-bay::3M', // 3M (Memorial) shares only 3 terminal stops (about 0.6 km) with 3C/3J, the shared-trunk minimum; its buses interline with them, while 3C/3J share 31 stops along Red River Rd (CIV-115)
  // CIV-3994 (Ryan picked separate cards for Muni 28 and 28R; Muni only, so every other agency's folding is untouched):
  // Muni's lettered Rapid and Express routes are their own services, not branches of the local route.
  'sfmta::28R', // 19th Avenue Rapid, beside 28 19th Avenue
  'sfmta::14R', // Mission Rapid, beside 14 Mission
  'sfmta::5R', // Fulton Rapid, beside 5 Fulton
  'sfmta::9R', // San Bruno Rapid, beside 9 San Bruno
  'sfmta::1X', // California Express, beside 1 California
  'sfmta::30X', // Marina Express, beside 30 Stockton
  'sfmta::38R', // Geary Rapid, beside 38 Geary
  // CIV-4163 (Ryan picked 1, Denver only, 2026-12-05): RTD's Limited routes are their own services (own name, own stops, own
  // timetable), not branches of the local route. Every other agency's folding is untouched.
  'rtd-denver::0L', // South Broadway Limited, beside 0 Broadway
  'rtd-denver::3L', // East Alameda Limited, beside 3 Alameda Avenue
  'rtd-denver::15L', // East Colfax Limited, beside 15 East Colfax Avenue
  'rtd-denver::169L', // Buckley / Tower DIA Limited, beside 169 Buckley Road
]);

export interface VariantFamily {
  base: string;
  members: { shortName: string; routeId: string; headway: number | null; routeVariant?: string }[];
}

/**
 * Detect lettered route variants of the same base (GRTC 1/1A/1B/1C style) among
 * one agency's features. Conservative: only numeric bases with single-letter
 * suffixes, and only when at least one lettered sibling exists.
 */
export function findVariantFamily(
  agencyFeatures: ShapeProperties[],
  shortName: string | null,
  period: TimePeriod,
  agencySlug?: string | null,
): VariantFamily | null {
  if (!shortName) return null;
  const m = shortName.match(BASE_RE) ?? (/^\d{1,3}$/.test(shortName) ? [shortName, shortName] : null);
  if (!m) return null;
  const base = m[1];
  if (agencySlug && EXCLUDED_VARIANT_FAMILIES.has(`${agencySlug}::${base}`)) return null;
  const excludedMember = (sn: string) => !!agencySlug && EXCLUDED_VARIANT_MEMBERS.has(`${agencySlug}::${sn}`);
  if (excludedMember(shortName)) return null;

  // Some feeds keep one route number for the whole family and put the branch code on trips.
  const explicitByVariant = new Map<string, { routeId: string; best: number | null }>();
  for (const p of agencyFeatures) {
    if (p.routeShortName !== shortName) continue;
    const variant = p.routeVariant?.trim();
    if (!variant || !p.routeId) continue;
    const hw = filterHeadway(p, period);
    const current = explicitByVariant.get(variant);
    if (!current) explicitByVariant.set(variant, { routeId: String(p.routeId), best: hw });
    else if (hw != null && (current.best == null || hw < current.best)) current.best = hw;
  }
  if (explicitByVariant.size >= 2) {
    const members = [...explicitByVariant.entries()]
      .map(([routeVariant, value]) => ({ shortName: routeVariant, routeVariant, routeId: value.routeId, headway: value.best }))
      .sort((a, b) => compareRouteNumber(a.shortName, b.shortName));
    return { base, members };
  }

  const byShort = new Map<string, { routeId: string; best: number | null; shapes: ShapeProperties[] }>();
  for (const p of agencyFeatures) {
    const sn = p.routeShortName;
    if (!sn || !p.routeId) continue;
    if (sn !== base && !(BASE_RE.test(sn) && sn.match(BASE_RE)![1] === base)) continue;
    if (excludedMember(sn)) continue;
    const hw = filterHeadway(p, period);
    const cur = byShort.get(sn);
    if (!cur) byShort.set(sn, { routeId: String(p.routeId), best: hw, shapes: [p] });
    else {
      if (hw != null && (cur.best == null || hw < cur.best)) cur.best = hw;
      cur.shapes.push(p);
    }
  }

  if (byShort.size < 2) return null;
  if (![...byShort.keys()].some(sn => sn !== base)) return null;

  const members = [...byShort.entries()]
    .map(([sn, v]) => ({ shortName: sn, routeId: v.routeId, headway: v.best }))
    .sort((a, b) => compareRouteNumber(a.shortName, b.shortName));

  // Additional guard beyond the name pattern + exclusion list above: keep only the largest
  // group of members that actually share a real trunk with each other, dropping the rest,
  // rather than requiring every member to connect to one fixed anchor. GRTC's own route map
  // confirms why this has to be a real graph search and not "compare everyone to the first
  // member alphabetically": base route 1 (Chamberlayne, a separate northbound corridor) sorts
  // first, but the real trunk is 1A/1B/1C's shared "Core Route" south of downtown -- anchoring
  // on 1 would wrongly block the whole family instead of just dropping 1. Confirmed the same
  // shape on CTA 55/55A/55N (55 = Garfield, an unrelated corridor; 55A/55N share 55th Street).
  const n = members.length;
  const adjacency: boolean[][] = Array.from({ length: n }, () => new Array<boolean>(n).fill(false));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const connected = hasSharedTrunk(byShort.get(members[i].shortName)!.shapes, byShort.get(members[j].shortName)!.shapes);
      adjacency[i][j] = adjacency[j][i] = connected;
    }
  }
  const seen = new Array<boolean>(n).fill(false);
  const components: number[][] = [];
  for (let start = 0; start < n; start++) {
    if (seen[start]) continue;
    const stack = [start];
    seen[start] = true;
    const component = [start];
    while (stack.length) {
      const cur = stack.pop()!;
      for (let k = 0; k < n; k++) {
        if (!seen[k] && adjacency[cur][k]) {
          seen[k] = true;
          stack.push(k);
          component.push(k);
        }
      }
    }
    components.push(component);
  }
  const largestSize = Math.max(...components.map(c => c.length));
  const largest = components.filter(c => c.length === largestSize);
  // No group of 2+ members shares a real trunk, or two equally-sized candidate groups tie --
  // don't guess which one is the real family.
  if (largestSize < 2 || largest.length !== 1) return null;
  const keepIndices = new Set(largest[0]);
  const foldedMembers = members.filter((_, i) => keepIndices.has(i));

  return { base, members: foldedMembers };
}
