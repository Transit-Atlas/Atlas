// CIV-5390 (Atlas-Internal#1613): the hosted MCP's release had no stop-edges files, because the release build staged only
// each agency's route file and timetable. stop_frequency then read each row's trips at its measuring stop: YRT 85 at
// Rutherford GO Platform 5, weekday Evening, read "5 trips from 7–9 PM" where 2 leave (the stop's all-routes count).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_ROUTE_SIDECARS } from '../shared/mcpSplitStore';

const source = readFileSync(join(import.meta.dirname, 'releaseMcpFiles.ts'), 'utf8');
const disk = readFileSync(join(import.meta.dirname, 'diskStore.ts'), 'utf8');

describe('the MCP release stages the stop-edges file (CIV-5390)', () => {
  it('stages the stop edges beside each route file', () => {
    expect(MCP_ROUTE_SIDECARS).toContain('stop-edges');
  });
  it('every sidecar the disk store reads is staged', () => {
    const read = [...disk.matchAll(/'-([a-z-]+)\.json'\)/g)].map(m => m[1]);
    expect(read.length).toBeGreaterThan(0);
    for (const name of read) expect(MCP_ROUTE_SIDECARS as readonly string[]).toContain(name);
  });
  it('the local-folder build links every sidecar, and the bucket build downloads the stop edges from the release', () => {
    expect(source).toMatch(/for \(const sidecar of MCP_ROUTE_SIDECARS\)/);
    expect(source).toMatch(/agencyFile\(slug, '-stop-edges'\)/);
    expect(source).toMatch(/r2Get\(agencyFileKey\(release!, slug, suffix\)\)/); // agencyFile: the build's folder, or the release
  });
});
