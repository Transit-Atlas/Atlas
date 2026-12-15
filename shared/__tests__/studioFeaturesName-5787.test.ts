import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { PAGE_NAMES } from '../pageNames';
import { STUDIO_COVERAGE_PATH, STUDIO_STATUS_OLD_PATH } from '../rules/paths';

describe('Studio Status page renamed Features (CIV-5787)', () => {
  it('is named Features at /studio/features, and "Status" no longer names it', () => {
    expect(PAGE_NAMES.studioCoverage).toBe('Features');
    expect(STUDIO_COVERAGE_PATH).toBe('/studio/features');
    expect(Object.values(PAGE_NAMES)).not.toContain('Status');
  });

  it('sends the old /studio/status address to the page', () => {
    expect(STUDIO_STATUS_OLD_PATH).toBe('/studio/status');
    const main = readFileSync(resolve(__dirname, '../../src/main.tsx'), 'utf8');
    expect(main).toContain('<Route path={STUDIO_STATUS_OLD_PATH} element={<Navigate to={FEATURE_ROUTES.studioCoverage} replace />} />');
  });
});
