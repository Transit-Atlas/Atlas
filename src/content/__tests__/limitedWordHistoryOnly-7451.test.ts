import { execFileSync } from 'node:child_process';
import { describe, expect, it } from 'vitest';

/**
 * CIV-7451: "limited" is History's word for a year with no steady frequency (CIV-5952). Every other card and list says "Irregular"
 * (IRREGULAR_PERIOD_SHORT_LABEL; Ryan, CIV-1238 and CIV-3136), so only History may use LIMITED_SERVICE_LABEL.
 */
const MAY_USE = [
  'mcp/atlasData/history.ts',
  'shared/noticeCopy.ts',
  'shared/noticeCopy/routeLabels.ts',
  'src/apps/history/HistoryAgencyPanel.tsx',
  'src/apps/history/historySnapshots.ts',
];

const files = (pattern: string) => execFileSync('git', ['grep', '-lE', pattern, '--', 'src', 'shared', 'mcp'], { encoding: 'utf8' })
  .trim().split('\n').filter(f => !/(__tests__\/|\.test\.tsx?$)/.test(f)).sort();

describe('"limited" is on History only (CIV-7451)', () => {
  it('no other card, list or answer uses its label', () => {
    expect(files('LIMITED_SERVICE_LABEL')).toEqual(MAY_USE);
  });
});
