import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { getHeadwayTiers } from '../../../../shared/colors';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_UNIT } from '../../../../shared/noticeCopy';
import { headwayTierNumber } from '../../../../shared/headwayText';

let friendly = false;
vi.mock('../../../context/ColorVisionContext', () => ({ useColorVision: () => ({ colorVisionFriendly: friendly, setColorVisionFriendly: () => {} }) }));

import { PersistentMapLegend } from '../PersistentMapLegend';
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
    // CIV-4910: the bar beside it is one rounded pill with a column per step, the number steps one width, the last its word's.
    expect(heading.nextElementSibling?.className).toContain('rounded-full');
    expect((heading.nextElementSibling as HTMLElement).style.gridTemplateColumns).toMatch(/^repeat\(\d+, minmax\(max-content, 1fr\)\) max-content$/);
    const tiers = getHeadwayTiers('default');
    const finite = tiers.filter(t => Number.isFinite(t.max));
    for (const t of finite) expect(container.textContent).toContain(headwayTierNumber(t.max));
    for (const t of finite) expect(container.textContent).not.toContain(t.label);
    expect(container.textContent).toContain(tiers.at(-1)!.label);
  });
});
