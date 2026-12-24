import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getHeadwayTiers } from '../../../../shared/colors';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_UNIT } from '../../../../shared/noticeCopy';
import { headwayTierNumber } from '../../../../shared/headwayText';

let friendly = false;
vi.mock('../../../context/ColorVisionContext', () => ({ useColorVision: () => ({ colorVisionFriendly: friendly, setColorVisionFriendly: () => {} }) }));

import { PersistentMapLegend } from '../PersistentMapLegend';
import { PART_PERIOD_LINE } from '../map/routeStyle';
import { FrequencyBar } from '../../../pages/pageParts';

// CIV-4910: each step is its colour with its number inside (data-legend-step).
const swatchColors = (container: HTMLElement) => [...container.querySelectorAll<HTMLElement>('[data-legend-step]')].map(e => e.style.background);

describe('legends follow the colour-vision setting, like the map', () => {
  it('the persistent map legend shows the default palette, then the friendly one', () => {
    friendly = false;
    const a = render(<PersistentMapLegend />);
    expect(swatchColors(a.container).length).toBeGreaterThanOrEqual(6);
    const defaults = swatchColors(a.container).slice(0, 6);
    a.unmount();
    friendly = true;
    const b = render(<PersistentMapLegend />);
    const friendlyColors = swatchColors(b.container).slice(0, 6);
    expect(friendlyColors).not.toEqual(defaults);
    expect(getHeadwayTiers('friendly').map(t => t.color)).not.toEqual(getHeadwayTiers('default').map(t => t.color));
  });

  it('the agency-page frequency bar changes with it too', () => {
    friendly = false;
    const a = render(<FrequencyBar counts={[1, 1, 1, 1, 1, 1, 1]} />);
    const defaults = [...a.container.querySelectorAll<HTMLElement>('button[style]')].map(e => e.style.background);
    a.unmount();
    friendly = true;
    const b = render(<FrequencyBar counts={[1, 1, 1, 1, 1, 1, 1]} />);
    const friendlyBars = [...b.container.querySelectorAll<HTMLElement>('button[style]')].map(e => e.style.background);
    expect(friendlyBars).not.toEqual(defaults);
    expect(friendlyBars[6]).toBe(defaults[6]); // the "no midday" grey is the same in both
  });
});

describe('the map legend names its unit once (CIV-4077, CIV-4686)', () => {
  it('label is "Frequency (min)" with only "Frequency" bold, and the steps are bare numbers', () => {
    friendly = false;
    const { container } = render(<PersistentMapLegend />);
    const heading = container.querySelector('[data-legend-bar] p')!;
    expect(heading.textContent).toBe(`${MAP_KEY_FREQUENCY} ${MAP_KEY_FREQUENCY_UNIT}`);
    expect(heading.className).not.toContain('font-bold');
    expect(heading.querySelector('.font-bold')!.textContent).toBe(MAP_KEY_FREQUENCY);
    // CIV-4686 (Ryan: "Frequency in mins w the colours beside it"): the label and the bar share one row.
    // CIV-4910: the colours beside it have a column per step, the number steps one width, the last its word's,
    // then the faded line's step.
    expect((heading.nextElementSibling as HTMLElement).style.gridTemplateColumns).toMatch(/^repeat\(\d+, minmax\(max-content, 1fr\)\) max-content max-content$/);
    const tiers = getHeadwayTiers('default');
    const finite = tiers.filter(t => Number.isFinite(t.max));
    for (const t of finite) expect(container.textContent).toContain(headwayTierNumber(t.max));
    for (const t of finite) expect(container.textContent).not.toContain(t.label);
    expect(container.textContent).toContain(tiers.at(-1)!.label);
  });
});

// CIV-4910, Ryan's words for the key: "not a pill in pill format here for the colour part specifically but for them to be the size
// of the pill" and "why would it not be integrated with the colour pill then". The faded line's step, in either theme, is one more
// step of the colour pill, filled top to bottom in the colour its line is drawn in, with no pill or rounding of its own.
describe('the "Part of the time" step is part of the colour pill, in both themes', () => {
  for (const lightMode of [true, false]) {
    it(lightMode ? 'light' : 'dark', () => {
      friendly = false;
      const { container } = render(<PersistentMapLegend lightMode={lightMode} />);
      const step = container.querySelector<HTMLElement>('[data-legend-faded]')!;
      expect(step.parentElement!.hasAttribute('data-legend-colours')).toBe(true);
      expect(step.parentElement!.parentElement!.hasAttribute('data-legend-pill')).toBe(true);
      expect(step.className).not.toMatch(/rounded|border|\bh-\d/);
      expect(step.querySelector('.rounded-full, [class*="rounded"]')).toBeNull();
      const line = PART_PERIOD_LINE[lightMode ? 'light' : 'dark'];
      expect(step.style.background).toContain(`${line.opacity * 100}%`);
      expect(step.style.background.toLowerCase()).toMatch(new RegExp(`${line.colour}|rgb\\(${[1, 3, 5].map(i => parseInt(line.colour.slice(i, i + 2), 16)).join(', ')}\\)`));
      // Words readable on it: the line's contrast colour on a near-solid fill, the panel's own text on a faint one.
      expect(step.style.color).toBe(lightMode ? 'var(--text-primary)' : 'rgb(17, 24, 39)');
    });
  }
});

// CIV-4269 (Ryan, of the key: "Honestly the label looks ugly as fuck", "Like mabe if we unbold the times in the albel idk"):
// the minute steps are regular weight; the word step and the heading's word keep their bold.
describe('the key\'s minute steps are not bold (CIV-4269)', () => {
  it('every number step is regular weight, the word step stays bold', () => {
    friendly = false;
    const { container } = render(<PersistentMapLegend />);
    const tiers = getHeadwayTiers('default');
    const steps = [...container.querySelectorAll<HTMLElement>('[data-legend-step]:not([data-legend-faded])')];
    const finite = tiers.filter(t => Number.isFinite(t.max)).length;
    for (const step of steps.slice(0, finite)) {
      expect(step.className, step.textContent!).toContain('font-normal');
      expect(step.className, step.textContent!).not.toContain('font-bold');
    }
    expect(steps[finite].textContent).toBe(tiers.at(-1)!.label);
    expect(steps[finite].className).toContain('font-bold');
  });
});
