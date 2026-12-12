import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { CardReportButton } from '../cardUi';
import { REPORT_MAP_SPOT_QUESTION, reportFormHint } from '../../../../shared/noticeCopy';

const openEmail = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/reportIssue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/reportIssue')>();
  return { ...actual, openAtlasProblemEmail: openEmail };
});

// CIV-4660: the map's right-click "Report a problem" opens the cards' own form for that spot.
describe('CardReportButton for a map spot', () => {
  it('opens at once on the map-spot choices, with no flag button or Change link', () => {
    render(<CardReportButton spot={{ x: 100, y: 100 }} title="Map issue near 1, 2" details="details" />);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText(REPORT_MAP_SPOT_QUESTION)).toBeTruthy();
    expect(screen.getByText(reportFormHint(false))).toBeTruthy();
    expect(screen.queryByRole('button', { name: /with this card/ })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Change' })).toBeNull();
    expect(screen.getByLabelText('The route line is missing or follows the wrong path')).toBeTruthy();
    expect(screen.queryByLabelText('The frequency is wrong')).toBeNull();
  });

  it('sends the spot report through the same email draft and closes', () => {
    const onClose = vi.fn();
    render(<CardReportButton spot={{ x: 100, y: 100 }} title="Map issue near 1, 2" details="**Atlas URL:** https://x" onClose={onClose} />);
    fireEvent.click(screen.getByLabelText('The stop is missing, misplaced or assigned incorrectly'));
    fireEvent.submit(screen.getByRole('dialog'));
    expect(openEmail).toHaveBeenCalledWith('Map issue near 1, 2', '**Atlas URL:** https://x', expect.objectContaining({
      reasons: ['Stop is missing, misplaced or assigned incorrectly'],
    }));
    expect(onClose).toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
