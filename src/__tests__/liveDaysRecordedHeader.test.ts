import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COVERAGE_LIVE_PROGRESS } from '../../shared/noticeCopy';

// CIV-4536 (Ryan, 2026-12-08: "1 but Live Days recorded or smth"): the Status table's days column says it is Live's.
describe("the Status page's Live days column", () => {
  it('reads "Live days recorded", from its one copy source', () => {
    expect(COVERAGE_LIVE_PROGRESS.label).toBe('Live days recorded');
    const page = readFileSync(resolve(__dirname, '../pages/StudioCoveragePage.tsx'), 'utf8');
    expect(page).toContain("{ key: 'recorded', header: LP.label,");
    expect(page).not.toMatch(/['"]Days recorded['"]/);
  });
});
