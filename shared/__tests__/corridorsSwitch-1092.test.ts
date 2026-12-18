import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CORRIDORS_ENABLED } from '../rules/flags';

// CIV-1092 (Ryan picked 1): "Combine shared stretches" is public as a Settings switch that starts off.
const read = (file: string) => readFileSync(resolve(__dirname, '../..', file), 'utf8');

describe('Combine shared stretches', () => {
  it('the flag is on in every build, not tied to the dev server', () => {
    expect(CORRIDORS_ENABLED).toBe(true);
    expect(read('shared/rules/flags.ts')).toMatch(/^export const CORRIDORS_ENABLED = true;$/m);
  });

  it('the switch starts off, and only ?corridors=1 opens it on', () => {
    expect(read('src/apps/Interval.tsx')).toContain("useState(() => FEATURES.corridors && !!readUrlParam(searchParams, LINK_SWITCHES.corridors))");
  });
});
