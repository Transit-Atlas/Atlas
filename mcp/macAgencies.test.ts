/**
 * CIV-5875 (Atlas-Internal#1843): agencies the local server may answer for that the hosted split lacks answer through split
 * files built on the Mac; nothing deployed imports that build. CIV-5877 (Ryan, 2026-12-15: "The MCP is ok for scheduled
 * data just not live"): Spokane's schedules are open to the hosted MCP, its Live recordings stay on the Mac.
 */
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { AtlasStore } from '../shared/mcpStore';
import { agencyShows, agencySlugsWithValue } from '../shared/agencyShows';
import { RECORDING_SLUGS } from '../shared/liveAccess';
import { mayRedistribute } from '../shared/rules/redistribution';
import { missingFromSplit, overlayStore } from './macAgencies';

describe('Mac-only agencies on the local MCP (CIV-5875)', () => {
  it('serves Spokane\'s schedules to every MCP and keeps its Live recordings on the Mac (CIV-5877)', () => {
    expect(mayRedistribute('spokane', 'public')).toBe(true);
    for (const place of ['liveAnalysis', 'liveMap'] as const) {
      expect(agencyShows('spokane', place, 'public')).toBe(false);
      expect(agencyShows('spokane', place, 'mac')).toBe(true);
    }
    // This test process runs as "public", as the release build and the hosted server do: no Spokane Live tool answers.
    expect(RECORDING_SLUGS).not.toContain('spokane');
    for (const slug of agencySlugsWithValue('mcp', 'mac')) expect(mayRedistribute(slug, 'public')).toBe(false);
  });

  it('lists only the agencies the split lacks that may be answered for here', async () => {
    const split = { catalog: async () => [{ slug: 'ttc' }, { slug: 'spokane' }, { slug: 'nyc-ferry' }], available: async () => new Set(['ttc']) } as unknown as AtlasStore;
    expect(await missingFromSplit(split)).toEqual(['spokane']);
  });

  it('reads a Mac-only agency from its own store and every other agency from the hosted split', async () => {
    const store = (name: string, slugs: string[]): AtlasStore => ({
      catalog: async () => [],
      available: async () => new Set(slugs),
      meta: async () => new Map(slugs.map(s => [s, { shortName: `${name}:${s}`, parentAgency: null, timezone: null }])),
      routeFeatures: async slug => [{ name, slug }] as never,
      stops: async () => null,
      index: async () => [{ name }] as never,
      historyIndex: async () => null,
      historyRoute: async () => null,
      comparison: async () => null,
      vehicles: async () => null,
      agencyPlaces: async () => Object.fromEntries(slugs.map(s => [s, [[0, 0]]])),
    });
    const both = overlayStore(store('split', ['ttc', 'miway']), store('mac', ['spokane', 'ttc']), new Set(['spokane']));
    expect([...await both.available()].sort()).toEqual(['miway', 'spokane', 'ttc']);
    expect(await both.routeFeatures('spokane')).toEqual([{ name: 'mac', slug: 'spokane' }]);
    expect(await both.routeFeatures('ttc')).toEqual([{ name: 'split', slug: 'ttc' }]);
    expect((await both.meta()).get('ttc')?.shortName).toBe('split:ttc');
    expect((await both.meta()).get('spokane')?.shortName).toBe('mac:spokane');
    expect(Object.keys((await both.agencyPlaces?.()) ?? {}).sort()).toEqual(['miway', 'spokane', 'ttc']);
    expect(await both.index()).toEqual([{ name: 'split' }]);
  });

  it('keeps the Mac build out of everything deployed and out of the release build', () => {
    const tracked = execSync('git ls-files workers api .github/workflows scripts pipeline shared mcp', { encoding: 'utf8' }).split('\n')
      .filter(f => /\.(ts|tsx|mts|mjs|js|ya?ml|sh)$/.test(f) && !/\.test\.|__tests__\//.test(f));
    const mac = /\bmacAgencies\b|\bmacSplit\b|agencyShowsMac/;
    // Only the local server's entry, its release loader, the Mac build itself and the local API may name them.
    const allowed = new Set(['mcp/atlas-mcp.ts', 'mcp/currentRelease.ts', 'mcp/macAgencies.ts', 'mcp/macSplit.ts', 'shared/agencyShowsMac.ts', 'shared/agencyShows.ts']);
    expect(tracked.filter(f => !allowed.has(f) && mac.test(readFileSync(f, 'utf8')))).toEqual([]);
    expect(readFileSync('mcp/splitRelease.ts', 'utf8')).not.toMatch(mac);
  });
});
