import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STUDIO_SCHEDULES_PATH, STUDIO_SCHEDULE_TYPO_PATH } from '../../../../shared/rules/paths';

const read = (p: string) => readFileSync(resolve(__dirname, p), 'utf8');

// CIV-4612: the Schedules page's fixes.
describe("Studio's Schedules page (CIV-4612)", () => {
  it('lists every changed route under the bar, one list per kind of change', () => {
    const fleet = read('../Fleet.tsx');
    expect(fleet).toMatch(/keys\.map\(k => \(\s*<section key=\{k\}[\s\S]*?<CardRouteList onSelect=\{onPick\} rows=\{groups\[k\]\.map\(r => impactRow\(file, r\)\)\} \/>/);
  });

  it("reads an agency's Live answer only on the Live page, so Schedules logs no Live 404", () => {
    expect(read('../Studio.tsx')).toContain("useLiveAgency(active && slug && page === 'live' ? slug : '')");
  });

  it('opens the singular address on the Schedules page', () => {
    expect(STUDIO_SCHEDULE_TYPO_PATH).toBe(`${STUDIO_SCHEDULES_PATH.replace(/s$/, '')}`);
    expect(read('../../../main.tsx')).toContain('<Route path={`${STUDIO_SCHEDULE_TYPO_PATH}/*`} element={<StudioSchedulesRedirect from={STUDIO_SCHEDULE_TYPO_PATH} />} />');
  });
});
