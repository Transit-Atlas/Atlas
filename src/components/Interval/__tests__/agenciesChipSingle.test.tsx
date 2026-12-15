import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { AgenciesChip } from '../FilterChips';
import { SELECT_ALL_LABEL, SELECT_NONE_LABEL } from '../../../../shared/noticeCopy';
import type { Agency } from '../../../App';

// CIV-5718 (Ryan, 2026-12-14: "in Live maybe we should move the agencies back into a filter thing like in normal map except
// you can only select one?"): Studio Live's agency choice is the main map's own Agencies chip, picking one agency at a time.
const agencies = [
  { slug: 'spokane', name: 'Spokane Transit', region: 'Washington' },
  { slug: 'halifax', name: 'Halifax Transit', region: 'Nova Scotia' },
] as unknown as Agency[];

describe('AgenciesChip single (CIV-5718)', () => {
  it('lists every agency, has no All or None, and a pick replaces the one chosen', () => {
    const set = vi.fn();
    render(<AgenciesChip single agencies={agencies} selectedAgencies={new Set(['spokane'])} setSelectedAgencies={set} bounds={null} open onToggle={() => {}} />);
    expect(screen.queryByText(SELECT_ALL_LABEL)).toBeNull();
    expect(screen.queryByText(SELECT_NONE_LABEL)).toBeNull();
    expect(screen.getByRole('button', { name: 'Spokane Transit' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Halifax Transit' }));
    expect(set).toHaveBeenCalledWith(new Set(['halifax']));
  });
});
