/** CIV-5733: what the top bar's fold check measures, kept apart from the browser so a unit test runs it. */
/** One drawn frame: each top-bar control's visible width and opacity, by its name. */
export type BarFrame = Record<string, [width: number, opacity: number]>;

/** Fewest part-way frames a fold may show: one or two is the swap Ryan saw ("it doesnt exist right now"). */
export const MIN_FOLD_FRAMES = 5;
const WIDTH_MOVED = 8;
const FADED = 0.3;

/** How many frames show a control part-way between where it started and ended, and whether any control changed at all. */
export function foldFrames(frames: readonly BarFrame[]): { changed: string[]; partWay: number } {
  const first = frames[0] ?? {};
  const last = frames[frames.length - 1] ?? {};
  const none: [number, number] = [0, 0];
  const names = [...new Set([...Object.keys(first), ...Object.keys(last)])];
  const between = (a: number, z: number, x: number, slack: number) => x > Math.min(a, z) + slack && x < Math.max(a, z) - slack;
  const wide = (k: string) => Math.abs((first[k] ?? none)[0] - (last[k] ?? none)[0]) > WIDTH_MOVED;
  const faded = (k: string) => Math.abs((first[k] ?? none)[1] - (last[k] ?? none)[1]) > FADED;
  const changed = names.filter(k => wide(k) || faded(k));
  const partWay = frames.filter(f => changed.some(k => {
    const [a, z, x] = [first[k] ?? none, last[k] ?? none, f[k] ?? none];
    return (wide(k) && between(a[0], z[0], x[0], 2)) || (faded(k) && between(a[1], z[1], x[1], 0.05));
  })).length;
  return { changed, partWay };
}

/** The problem with one open or close, or null. */
export function foldProblem(frames: readonly BarFrame[]): string | null {
  const { changed, partWay } = foldFrames(frames);
  if (!changed.length) return 'the top bar did not change';
  return partWay < MIN_FOLD_FRAMES ? `the top bar swapped with ${partWay} part-way frames (${changed.join(', ')})` : null;
}
