/** CIV-6775: which of the cards named by hand (agency::route id::direction[|destination]|day|part of the day) have no line left in an agency's file. */
type Line = { routeId?: unknown; directionId?: unknown; headsign?: unknown; day?: unknown; stopId?: unknown };

export function namesMatchingNothing(names: readonly string[], agency: string, lines: readonly Line[]): string[] {
  const held = new Set(lines.filter(p => p.routeId != null && p.stopId == null).flatMap(p => {
    const direction = `${agency}::${p.routeId}::${p.directionId}`;
    return [`${direction}|${p.day}`, `${direction}|${p.headsign}|${p.day}`];
  }));
  return names.filter(name => name.startsWith(`${agency}::`) && !held.has(name.slice(0, name.lastIndexOf('|'))));
}
