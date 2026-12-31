/**
 * CIV-7730: saves the steady numbers and faded marks (shared/steadyCardRows.ts) in an agency's file as the release is built.
 *
 * They are worked out on a copy read the way the app reads the file, always fresh: whatever marks the file came with are
 * dropped. Only the marks and their version go back, so nothing else in the file changes. The version is on each line because
 * the day files (shared/agencyDayFiles.ts) are read without the rest of the file. The map tiles, made next from the same
 * features, read these same marks.
 */
import { normalizeRouteFilterFeatures } from '../shared/routeFilterNormalize.js';
import { CARD_MARKS_VERSION, forgetSavedMarks } from '../shared/steadyCardRows.js';

type Feature = { geometry?: { type?: string } | null; properties?: Record<string, unknown> | null };

const MARKS = ['steadyRowHeadwayByPeriod', 'partPeriodLineByPeriod'] as const;

/** Saves the marks on one agency's features, in place; returns how many lines were checked and how many carry a mark. */
export function saveCardMarks(features: readonly Feature[]): { checked: number; marked: number } {
  forgetSavedMarks(features);
  const copies = features.map(f => ({ ...f, properties: structuredClone(f.properties) }));
  normalizeRouteFilterFeatures(copies);
  let checked = 0, marked = 0;
  features.forEach((f, i) => {
    const p = f.properties, read = copies[i].properties;
    if (!p || !read) return;
    for (const mark of MARKS) {
      if (read[mark] == null) delete p[mark];
      else p[mark] = read[mark];
    }
    if (f.geometry?.type !== 'LineString' || p.stopId != null || p.routeId == null) return;
    p.cardMarksVersion = CARD_MARKS_VERSION;
    checked++;
    if (MARKS.some(mark => p[mark] != null)) marked++;
  });
  return { checked, marked };
}
