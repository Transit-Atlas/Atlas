import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4865: the edge-gap audits read their periods through one loader (auditFeeds edgeGapPeriods), not a copy each.
describe('edge-gap audits share one loader (CIV-4865)', () => {
  for (const name of ['audit-edge-gap-amounts', 'audit-edge-gap-impact']) {
    it(`${name} reads periods through edgeGapPeriods`, () => {
      const src = readFileSync(new URL(`./${name}.ts`, import.meta.url), 'utf8');
      expect(src).toMatch(/edgeGapPeriods\(/);
      expect(src).not.toMatch(/computeRawDepartures\(|readGtfsZip\(|serviceWindow\(/);
    });
  }
});
