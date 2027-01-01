/** Stops in short form, as places in their row's own stop order: "4-31,35", or "=<id>" for one outside it. Neighbouring stops mostly share a value, and by id the stop-times file grew far more. */
export function packedPlaces(stopIds: Iterable<string>, order: readonly string[]): string {
  // A loop's stop is in the order twice; it is named by its last place.
  const place = new Map(order.map((id, i) => [id, i])), places: number[] = [], others: string[] = [], runs: number[][] = [];
  for (const id of stopIds) { const i = place.get(id); if (i == null) others.push(`=${id}`); else places.push(i); }
  for (const i of places.sort((a, b) => a - b)) { const run = runs.at(-1); if (run && i === run[1] + 1) run[1] = i; else runs.push([i, i]); }
  return [...runs.map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`)), ...others].join(',');
}

/** Whether `stopId` is one of the stops packedPlaces wrote for this order. */
export function isAtPackedPlaces(runs: string, order: readonly string[], stopId: string): boolean {
  const i = order.lastIndexOf(stopId);
  return runs.split(',').some(part => {
    if (part.startsWith('=')) return part.slice(1) === stopId;
    const [from, to = from] = part.split('-').map(Number);
    return i >= 0 && i >= from && i <= to;
  });
}
