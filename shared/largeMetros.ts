/** Ranking of the "large metro" list from the committed official population files. Pure, no I/O. */
import { parseCsvText } from './csvText';

export interface LargeMetro {
  country: 'United States' | 'Canada';
  /** The official name as the boundary services give it (Census BASENAME, StatCan CMA name). */
  name: string;
  population: number;
  rank: number;
}

export const TOP_US = 50;
export const TOP_CA = 10;

/** Key for matching an area's official name: no parentheticals, no spacing around hyphens, lower case. */
export function metroKey(name: string): string {
  return name.replace(/\([^)]*\)/g, '').replace(/\s*-\s*/g, '-').replace(/\s+/g, ' ').trim().toLowerCase();
}

export function rankLargeMetros(usCsv: string, caCsv: string): LargeMetro[] {
  const us = parseCsvText(usCsv)
    .filter(r => r.LSAD === 'Metropolitan Statistical Area')
    .map(r => ({ name: r.NAME, population: Number(r.POPESTIMATE2024) }))
    .sort((a, b) => b.population - a.population)
    .slice(0, TOP_US);
  const ca = parseCsvText(caCsv)
    .map(r => ({ name: r.GEO, population: Number(r.POPULATION2021) }))
    .sort((a, b) => b.population - a.population)
    .slice(0, TOP_CA);
  return [
    ...us.map((m, i) => ({ country: 'United States' as const, ...m, rank: i + 1 })),
    ...ca.map((m, i) => ({ country: 'Canada' as const, ...m, rank: i + 1 })),
  ];
}
