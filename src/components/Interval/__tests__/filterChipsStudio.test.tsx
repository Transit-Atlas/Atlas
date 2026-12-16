import { describe, expect, it } from 'vitest';
import { render } from '@testing-library/react';
import { FilterChips } from '../FilterChips';
import { AGENCIES_FILTER_LABEL, DAY_LABEL, FREQUENCY_LABEL, MODE_LABEL, PILL_VALUE_SEPARATOR, TIME_LABEL } from '../../../../shared/noticeCopy';

// CIV-2940 (#1814): Studio's map with no page open colours its lines by frequency, so it gets the map's own Frequency,
// Day, Time and Mode chips and no Agencies toggle (Ryan picked 5). The main map's full row keeps its Agencies chip.
const props = {
  maxHeadway: Infinity,
  setMaxHeadway: () => {},
  selectedModes: new Set<number>(),
  setSelectedModes: () => {},
  day: 'Weekday' as const,
  setDay: () => {},
  period: 'all' as const,
  setPeriod: () => {},
  agencies: [],
  selectedAgencies: new Set<string>(),
  setSelectedAgencies: () => {},
  bounds: null,
};

const chipLabels = (variant: 'studio' | 'full') => {
  const { container } = render(<FilterChips {...props} variant={variant} />);
  // CIV-5733: every top-bar variant is one row, so chips a variant doesn't use are folded away (still mounted): count the shown ones.
  return [...container.querySelectorAll('button')].filter(b => !b.closest('[data-mode-collapse="shut"]') && !b.closest('.lg\\:hidden')).map(b => b.textContent?.trim() ?? '');
};

describe('FilterChips studio variant', () => {
  it('shows Frequency, Day, Time and Mode, and no Agencies', () => {
    expect(chipLabels('studio')).toEqual([FREQUENCY_LABEL, `${DAY_LABEL} ${PILL_VALUE_SEPARATOR} Weekday`, TIME_LABEL, MODE_LABEL]);
  });
  it('leaves the main map\'s Agencies chip in place', () => {
    expect(chipLabels('full')).toContain(AGENCIES_FILTER_LABEL);
  });
});
