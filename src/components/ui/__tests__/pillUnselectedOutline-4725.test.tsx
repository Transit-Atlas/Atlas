import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import Pill from '../Pill';
import PillGroup from '../PillGroup';
import { CONTROL_ACTIVE, CONTROL_INACTIVE, CONTROL_INACTIVE_OUTLINED } from '../../../styles';

// CIV-4725: a pill group's unselected options are outlined with no fill, so only the selected one reads as filled.
const has = (el: HTMLElement, classes: string) => classes.split(' ').every(c => el.className.split(' ').includes(c));

describe('Pill: unselected options in a group are outlined, not grey-filled (CIV-4725)', () => {
  it('a PillGroup fills only its selected option', () => {
    render(<PillGroup label="Day" value="wk" onChange={() => {}} options={[['wk', 'Weekday'], ['sat', 'Saturday'], ['sun', 'Sunday']]} />);
    expect(has(screen.getByRole('button', { name: 'Weekday' }), CONTROL_ACTIVE)).toBe(true);
    for (const name of ['Saturday', 'Sunday']) {
      const pill = screen.getByRole('button', { name });
      expect(has(pill, CONTROL_INACTIVE_OUTLINED), name).toBe(true);
      expect(pill.className).not.toContain('bg-[var(--control-inactive-bg)]');
    }
  });
  it('an action pill (no selected prop) keeps its fill', () => {
    render(<Pill>Save</Pill>);
    expect(has(screen.getByRole('button', { name: 'Save' }), CONTROL_INACTIVE)).toBe(true);
  });
});
