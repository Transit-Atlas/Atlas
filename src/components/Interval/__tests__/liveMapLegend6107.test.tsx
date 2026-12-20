// @vitest-environment jsdom
// CIV-6107: in Live the map key says the colours now read the live gaps (Frequency now, Studio's Frequency tiers),
// and its grey line is named Not measured; off Live the key is unchanged.
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_NOW, MAP_KEY_FREQUENCY_UNIT } from '../../../../shared/noticeCopy';
import { NOT_MEASURED_LABEL } from '../../../../shared/liveWording';

vi.mock('../../../context/ColorVisionContext', () => ({ useColorVision: () => ({ colorVisionFriendly: false, setColorVisionFriendly: () => {} }) }));

import { PersistentMapLegend } from '../PersistentMapLegend';

describe('the map key in Live (CIV-6107)', () => {
  it('Live: Frequency now, with the grey line named Not measured', () => {
    const { container } = render(<PersistentMapLegend live />);
    const heading = container.querySelector('[data-legend-bar] p')!;
    expect(heading.textContent).toBe(`${MAP_KEY_FREQUENCY_NOW} ${MAP_KEY_FREQUENCY_UNIT}`);
    expect([...heading.querySelectorAll('.font-bold')].map(e => e.textContent).join(' ')).toBe(MAP_KEY_FREQUENCY_NOW);
    // CIV-4910: the grey line is the pill's last step, and one step only; phones under 375px show it above the pill.
    expect([...container.querySelectorAll('[data-legend-faded]')].map(e => e.textContent)).toEqual([NOT_MEASURED_LABEL]);
    expect(container.querySelector('[data-legend-colours]')!.lastElementChild!.hasAttribute('data-legend-faded')).toBe(true);
    expect(container.querySelector('[data-legend-faded-line]')!.textContent).toBe(NOT_MEASURED_LABEL);
  });

  it('off Live: Frequency as before, no grey line', () => {
    const { container } = render(<PersistentMapLegend />);
    const heading = container.querySelector('[data-legend-bar] p')!;
    expect(heading.textContent).toBe(`${MAP_KEY_FREQUENCY} ${MAP_KEY_FREQUENCY_UNIT}`);
    expect(container.textContent).not.toContain(NOT_MEASURED_LABEL);
  });
});
