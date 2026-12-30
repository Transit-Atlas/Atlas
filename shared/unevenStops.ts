/**
 * CIV-7566: where the buses behind a stop card line don't come evenly, as the stop-times file holds it. The build tests them (pipeline/unevenStops.ts) and
 * keeps only the finished range. Each row is named once, with the stops as places in its own stop order, since neighbouring stops mostly share a range:
 * by row and stop the same marks made that file 19 to 48% larger.
 */
import type { PeriodKey } from './config.js';

/**
 * The range a line gives: its usual wait to its longest, in minutes; `low` 0 where it has too few buses for a number. `upTo` is the slowest number that
 * fails the test, worked out in the build on the unrounded waits: a line showing more than it passes. Missing where the longest wait is too long against
 * the average one, since every number fails then.
 */
export interface UnevenStop { low: number; longest: number; upTo?: number; fill?: UnevenFill; /** Where the line can give its trips: the hours (24 and 25 after midnight) its own buses leave this stop in that part of the day. The row's other hours are read at another stop. */ hours?: number[] }
/**
 * Buses of the route that leave this stop for the same last stop under other signs, where they would make the line come evenly (Strategy, 2026-12-26). The card
 * counts them only for a sign with no line of its own in that part of the day, which only the card knows, so the build tests each choice of `signs`: `passes` holds
 * [choice, the slowest number it fails for], a choice being 1 for the first sign, 2 for the second, 4 for the third and so on, added up.
 */
export interface UnevenFill { signs: string[]; passes: Array<[choice: number, upTo: number]> }
type Marks = Partial<Record<PeriodKey, UnevenStop>>;
/** A row's marks at a stop: for its own buses, and for every bus going to its destination. */
export interface UnevenAtStop { own?: Marks; toward?: Marks }
export type UnevenStops = Record<string, UnevenAtStop>;
/** Per kind and period: range ("13-23", "13-23<14" with `upTo`, and "~0.2:1=0,3=9" after it with `fill`: signs 0 and 2, then each choice and its number, then "@9.14" with `hours`) -> stops ("4-31,35", or "=<id>" for one outside the row's order). */
export type PackedUneven = { [K in keyof UnevenAtStop]?: Partial<Record<PeriodKey, Record<string, string>>> } & { /** The signs `fill` names, by their place here. */ signs?: string[] };

const KINDS = ['own', 'toward'] as const;

export function packUneven(stops: UnevenStops, order: readonly string[]): PackedUneven {
  const place = new Map(order.map((id, i) => [id, i])), out: PackedUneven = {}, signs: string[] = [];
  const signAt = (sign: string) => { const i = signs.indexOf(sign); return i >= 0 ? i : signs.push(sign) - 1; };
  for (const kind of KINDS) {
    const at = new Map<string, { places: number[]; others: string[] }>();
    for (const [stopId, marks] of Object.entries(stops)) {
      for (const [period, { low, longest, upTo, fill, hours }] of Object.entries(marks[kind] ?? {})) {
        const filled = fill ? `~${fill.signs.map(signAt).join('.')}:${fill.passes.map(([choice, n]) => `${choice}=${n}`).join(',')}` : '';
        const id = `${period} ${low}-${longest}${upTo == null ? '' : `<${upTo}`}${filled}${hours ? `@${hours.join('.')}` : ''}`, group = at.get(id) ?? { places: [], others: [] }, i = place.get(stopId);
        if (i == null) group.others.push(`=${stopId}`); else group.places.push(i);
        at.set(id, group);
      }
    }
    for (const [id, { places, others }] of at) {
      const [period, range] = id.split(' ') as [PeriodKey, string], runs: number[][] = [];
      for (const i of places.sort((a, b) => a - b)) { const run = runs.at(-1); if (run && i === run[1] + 1) run[1] = i; else runs.push([i, i]); }
      ((out[kind] ??= {})[period] ??= {})[range] = [...runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)), ...others].join(',');
    }
  }
  if (signs.length > 0) out.signs = signs;
  return out;
}

/** The marks at `stopIds`; undefined where there are none. */
export function unevenAt(packed: PackedUneven, order: readonly string[], stopIds: readonly string[]): UnevenStops | undefined {
  let out: UnevenStops | undefined;
  // A loop's stop is in the order twice; it is packed by its last place.
  const place = new Map(order.map((id, i) => [id, i]));
  for (const stopId of stopIds) {
    const i = place.get(stopId);
    for (const kind of KINDS) {
      for (const [period, ranges] of Object.entries(packed[kind] ?? {}) as [PeriodKey, Record<string, string>][]) {
        for (const [range, stops] of Object.entries(ranges)) {
          const here = stops.split(',').some(part => {
            if (part.startsWith('=')) return part.slice(1) === stopId;
            const [from, to = from] = part.split('-').map(Number);
            return i != null && i >= from && i <= to;
          });
          if (!here) continue;
          const [all, leaving] = range.split('@'), [waits, filled] = all.split('~'), [low, longest, upTo] = waits.split(/[-<]/).map(Number), [names, choices] = filled?.split(':') ?? [];
          const fill = filled ? { signs: names.split('.').map(n => packed.signs![Number(n)]), passes: choices.split(',').map(c => c.split('=').map(Number) as [number, number]) } : undefined;
          (((out ??= {})[stopId] ??= {})[kind] ??= {})[period] = { low, longest, ...(upTo != null ? { upTo } : {}), ...(fill ? { fill } : {}), ...(leaving ? { hours: leaving.split('.').map(Number) } : {}) };
        }
      }
    }
  }
  return out;
}
