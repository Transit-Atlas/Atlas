import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { AreaConfig } from '../../../shared/areas';
import { DEV_AREA_CONFIGS } from '../devAreaConfigs';

// CIV-5370 (Atlas-Internal#1680): the glob pointed at src/config/areas, which does not exist, so the dev server had no areas.
// The same files the build reads (scripts/prerender-routes.ts): config/areas/*.json without the "_" files.
const buildFiles = readdirSync('config/areas').filter(f => f.endsWith('.json') && !f.startsWith('_'));
const buildAreas = buildFiles.map(f => JSON.parse(readFileSync(join('config/areas', f), 'utf8')) as AreaConfig);

describe('DEV_AREA_CONFIGS', () => {
  it('is not empty', () => {
    expect(DEV_AREA_CONFIGS.length).toBeGreaterThan(0);
  });

  it('holds the same slugs as the config/areas files the build reads', () => {
    expect(DEV_AREA_CONFIGS.map(a => a.slug).sort()).toEqual(buildAreas.map(a => a.slug).sort());
  });

  it('holds the same configs, and none of the "_" files', () => {
    const bySlug = new Map(DEV_AREA_CONFIGS.map(a => [a.slug, a]));
    for (const area of buildAreas) expect(bySlug.get(area.slug)).toEqual(area);
    expect(DEV_AREA_CONFIGS.every(a => typeof a.slug === 'string' && Array.isArray(a.agencies))).toBe(true);
  });
});
