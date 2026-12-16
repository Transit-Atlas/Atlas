import { createRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { CardReportButton, REPORT_REASON, type CardReportButtonHandle } from '../cardUi';
import { REPORT_CATEGORY_QUESTION, REPORT_DETAILS_OPTIONAL, REPORT_DETAILS_PLACEHOLDER, REPORT_DETAILS_REQUIRED, REPORT_NEEDS_REASON } from '../../../../shared/noticeCopy';

const openEmail = vi.hoisted(() => vi.fn());
vi.mock('../../../utils/reportIssue', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../utils/reportIssue')>();
  return { ...actual, openAtlasProblemEmail: openEmail };
});

const FILTER_LABEL = 'The map, filter, search or route selection is wrong';

function openCategory(name: RegExp) {
  render(<CardReportButton title="Test card" details="details" />);
  fireEvent.click(screen.getByRole('button', { name: 'Report a problem with this card' }));
  fireEvent.click(screen.getByRole('button', { name }));
}

describe('CardReportButton single-choice subjects and weights', () => {
  beforeEach(() => openEmail.mockClear());

  it('shows the one choice as a line, sends it with the typed details, and requires those details', () => {
    openCategory(/Finding routes/);
    expect(screen.getByText(FILTER_LABEL).className).toContain('font-normal');
    expect(screen.queryByText(REPORT_CATEGORY_QUESTION.filter)).toBeNull();
    expect(screen.queryByLabelText(FILTER_LABEL)).toBeNull();
    expect(screen.queryAllByRole('checkbox')).toHaveLength(0);

    const box = screen.getByPlaceholderText(REPORT_DETAILS_PLACEHOLDER);
    expect(box.className).toContain('font-normal');
    expect(box.className).not.toContain('font-bold');
    expect(box.closest('label')?.textContent).toContain(REPORT_DETAILS_REQUIRED);
    expect(box.closest('label')?.textContent).not.toContain(REPORT_DETAILS_OPTIONAL);

    fireEvent.submit(screen.getByRole('dialog'));
    expect(openEmail).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toBe(REPORT_NEEDS_REASON);

    fireEvent.change(box, { target: { value: 'The search missed a route I can see.' } });
    fireEvent.submit(screen.getByRole('dialog'));
    expect(openEmail).toHaveBeenCalledWith('Test card', 'details', {
      reasons: [REPORT_REASON.filter],
      frequencyReasons: [],
      description: 'The search missed a route I can see.',
    });
  });

  it('lets a pre-checked single choice send with no details', () => {
    const ref = createRef<CardReportButtonHandle>();
    render(<CardReportButton ref={ref} title="Test card" details="details" />);
    act(() => { ref.current?.openWithReason(REPORT_REASON.stop); });

    const box = screen.getByPlaceholderText(REPORT_DETAILS_PLACEHOLDER);
    expect(box.closest('label')?.textContent).toContain(REPORT_DETAILS_OPTIONAL);
    expect(box.closest('label')?.textContent).not.toContain(REPORT_DETAILS_REQUIRED);
    expect(box.getAttribute('aria-required')).toBe('false');

    fireEvent.submit(screen.getByRole('dialog'));
    expect(openEmail).toHaveBeenCalledWith('Test card', 'details', {
      reasons: [REPORT_REASON.stop],
      frequencyReasons: [],
      description: '',
    });
  });

  it('sends only the single choice after Change, dropping a reason checked under the route subject', () => {
    openCategory(/This route/);
    fireEvent.click(screen.getAllByRole('checkbox')[0]);
    fireEvent.click(screen.getByRole('button', { name: 'Change' }));
    fireEvent.click(screen.getByRole('button', { name: /Finding routes/ }));

    const box = screen.getByPlaceholderText(REPORT_DETAILS_PLACEHOLDER);
    expect(box.closest('label')?.textContent).toContain(REPORT_DETAILS_REQUIRED);
    fireEvent.change(box, { target: { value: 'The search missed a route I can see.' } });
    fireEvent.submit(screen.getByRole('dialog'));
    expect(openEmail).toHaveBeenCalledWith('Test card', 'details', {
      reasons: [REPORT_REASON.filter],
      frequencyReasons: [],
      description: 'The search missed a route I can see.',
    });
  });

  it('keeps the route choices regular and spaced, the question medium, and the details note true to the moment', () => {
    openCategory(/This route/);
    const question = screen.getByText(REPORT_CATEGORY_QUESTION.route);
    expect(question.className).toContain('font-medium');
    expect(question.className).not.toContain('font-black');
    expect(question.parentElement?.className).toContain('items-start');

    const change = screen.getByRole('button', { name: 'Change' });
    expect(change.className).toContain('font-normal');
    expect(change.className).toContain('shrink-0');
    expect(change.className).not.toContain('font-black');

    const routeLabels = [
      'The route or agency is missing',
      'The route or branch is combined incorrectly',
      'The route name, number, destination or direction is wrong',
      'The frequency is wrong',
      'The schedule, day or time-period service is wrong',
      'The route line is missing or follows the wrong path',
      'The route data is out of date',
    ];
    for (const label of routeLabels) {
      const text = screen.getByText(label);
      expect(text.className).toContain('font-normal');
      expect(text.className).not.toContain('font-bold');
    }
    expect(screen.getAllByRole('checkbox')).toHaveLength(routeLabels.length);
    expect(screen.getByLabelText(routeLabels[0]).closest('label')?.parentElement?.className).toContain('space-y-1.5');

    const box = screen.getByPlaceholderText(REPORT_DETAILS_PLACEHOLDER);
    expect(box.closest('label')?.textContent).toContain(REPORT_DETAILS_REQUIRED);
    fireEvent.click(screen.getByLabelText('The route data is out of date'));
    expect(box.closest('label')?.textContent).toContain(REPORT_DETAILS_OPTIONAL);
    expect(box.closest('label')?.textContent).not.toContain(REPORT_DETAILS_REQUIRED);
  });
});
