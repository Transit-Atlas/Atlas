/**
 * The split build ranks from the summaries it just made, with no second pass over the route file: its index entry
 * and the ranking files from it are byte for byte the separate index build's (localData indexAgency), on the same
 * fixture routes.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';
import { splitPaths } from '../shared/mcpSplitStore';
import { DAY_TYPES, type DayType } from '../shared/rules/days';
import type { RouteSummary } from '../shared/mcpStore';

const FIXTURES = ['ttc-29-weekday.json', 'cta-35-weekday-civ4255.json', 'cta-green-weekday.json', 'go-lw-weekday.json', 'bart-yellow-weekday.json'];
const features = FIXTURES.flatMap(f => (JSON.parse(readFileSync(join(import.meta.dirname, '../src/utils/__tests__/fixtures', f), 'utf8')) as { features: Array<{ geometry: unknown; properties: Record<string, unknown> }> }).features
  .map(x => ({ ...x, geometry: { type: 'LineString', coordinates: [[0, 0], [0, 1]] } })));
const AGENCY = { slug: 'fixture', name: 'Fixture Transit', region: 'Ontario', cities: ['Toronto'], lastFeedExpiry: '20271231', center: [43.7, -79.4] as [number, number] };

describe('the split ranking index from its own summaries', () => {
  it('is byte for byte the separate index build entry and ranking files', async () => {
    const data = await import('./atlasData');
    const { indexAgency } = await import('./localData');
    const { agencyFiles, indexEntryOf, rankFiles } = await import('./splitBuild');
    data.useStore(memoryStore({ catalog: [AGENCY], meta: { fixture: { shortName: 'FX', parentAgency: 'Fixture Parent' } }, files: { fixture: features as never } }));
    const a = (await data.availableAgencies())[0];
    const separate = await indexAgency(a, 'Fixture Parent');
    const made = new Map(await agencyFiles(a));
    const byDay: Partial<Record<DayType, RouteSummary[]>> = {};
    for (const d of DAY_TYPES) byDay[d] = (made.get(splitPaths.summary(a.slug, d)) as RouteSummary[] | undefined) ?? [];
    expect(byDay.Weekday?.length).toBeGreaterThan(0);
    const merged = indexEntryOf(a, byDay, 'Fixture Parent');
    expect(JSON.stringify(merged)).toBe(JSON.stringify(separate));
    const bytes = (index: typeof separate[]) => rankFiles(index).map(([p, v]) => `${p}\n${JSON.stringify(v)}`).join('\n');
    expect(bytes([merged])).toBe(bytes([separate]));
  });
});
