// @vitest-environment jsdom
// CIV-6065 (Atlas-Internal#1875): an hour bar's colour is the tier of the figure it shows. It used to take one branch's longest
// gap, so DRT 900's every 15 on a Saturday evening was drawn in the colour for 31 to 60 minutes.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { SPARKLINE_HOURS } from '../../../../shared/config';
import { HEADWAY_TIERS, headwayToTierColor } from '../../../../shared/colors';
import { HeadwaySparkline } from '../HeadwaySparkline';

const root = join(__dirname, '../../../..');
const asDrawn = (colour: string) => { const el = document.createElement('div'); el.style.background = colour; return el.style.background; };

describe('an hour bar is the colour of its own figure (CIV-6065)', () => {
  it('every tier, at and just over its ceiling, in every hour', () => {
    const ceilings = HEADWAY_TIERS.map(t => t.max).filter(Number.isFinite);
    const waits = ceilings.flatMap(max => [max, max + 1]);
    const byHour = Object.fromEntries(SPARKLINE_HOURS.map((h, i) => [h, waits[i % waits.length]]));
    const { container } = render(<HeadwaySparkline byHour={byHour} period="all" />);
    const drawn = [...container.querySelectorAll<HTMLElement>('[style*="background"]')].filter(el => el.style.height).map(el => el.style.background);
    expect(drawn).toHaveLength(SPARKLINE_HOURS.length);
    expect(drawn).toEqual(SPARKLINE_HOURS.map(h => asDrawn(headwayToTierColor(byHour[h]))));
  });

  it('the chart and its model read no longest gap, so nothing but the figure can colour a bar', () => {
    for (const file of ['src/components/Interval/HeadwaySparkline.tsx', 'shared/hourChartModel.ts']) {
      expect(readFileSync(join(root, file), 'utf8'), file).not.toMatch(/maxGap/i);
    }
  });
});
