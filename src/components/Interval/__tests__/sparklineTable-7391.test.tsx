// CIV-7391: the route card's hour chart gave a screen reader no figures.
import { render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { FREQUENCY_LABEL, SCHEDULE_OVERVIEW_TITLE, TIME_LABEL } from '../../../../shared/noticeCopy';
import { clockTime } from '../../../../shared/timeText';
import { countOf } from '../../../../shared/overflowText';
import { headwayEvery } from '../../../utils/headwayText';
import { CountSparkline, HeadwaySparkline } from '../HeadwaySparkline';

it('lists each hour with trips in a hidden table, in the card’s words', () => {
  render(<HeadwaySparkline byHour={{ 7: 30, 8: null, 9: null }} tripsByHour={{ 8: 2, 9: 0 }} />);
  const table = screen.getByRole('table', { name: SCHEDULE_OVERVIEW_TITLE });
  expect(table.parentElement).toHaveClass('sr-only');
  expect(within(table).getAllByRole('columnheader').map(c => c.textContent)).toEqual([TIME_LABEL, FREQUENCY_LABEL]);
  expect(within(table).queryByRole('button')).toBeNull();
  expect(within(table).getAllByRole('row').slice(1).map(r => r.textContent)).toEqual([
    `${clockTime(7 * 60)}${headwayEvery(30)}`,
    `${clockTime(8 * 60)}${countOf(2, 'trip')}`,
  ]);
});

it('a chart of counts gets no frequency table', () => {
  render(<CountSparkline countByHour={{ 12: 1790 }} color="#888" />);
  expect(screen.queryByRole('table')).toBeNull();
});
