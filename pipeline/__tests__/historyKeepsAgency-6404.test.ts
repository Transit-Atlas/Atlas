import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { historyKeepsAgency } from '../historyKeepsAgency';

// CIV-6404 (#1682): an agency not in the agency index (no config file) is left out of History, whatever its published
// sidecars hold.
const configured = (slug: string) => { try { readFileSync(`config/agencies/${slug}.json`); return true; } catch { return false; } };

describe('History keeps only agencies Atlas has (CIV-6404)', () => {
  it('drops southportlandme, removed as a duplicate of portlandme', () => {
    expect(historyKeepsAgency('southportlandme', configured)).toBe(false);
    expect(historyKeepsAgency('portlandme', configured)).toBe(true);
  });
  it('build-history filters its agencies through the index it loads', () => {
    expect(readFileSync('pipeline/build-history.ts', 'utf8')).toMatch(/if \(!historyKeepsAgency\(slug, s => registryBySlug\.has\(s\)\)\) delete archiveRoutes\[slug\];/);
  });
});
