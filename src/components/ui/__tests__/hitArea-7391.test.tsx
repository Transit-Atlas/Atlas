// CIV-7391: search's X, the Settings switches and the chart's expand button took presses on less than 24px.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { HIT_AREA_24 } from '../../../styles';
import { ExpandButton } from '../ExpandDialog';
import SearchClearButton from '../SearchClearButton';
import Toggle from '../Toggle';

it.each([
  ['search X in the top bar', <SearchClearButton variant="bar" onClear={() => {}} />],
  ['search X in a pill', <SearchClearButton variant="pill" onClear={() => {}} />],
  ['switch', <Toggle on onToggle={() => {}} label="x" />],
  ['expand', <ExpandButton label="x" onClick={() => {}} />],
])('%s has a 24px press area, positioned on the button', (_, control) => {
  render(control);
  const button = screen.getByRole(_ === 'switch' ? 'switch' : 'button');
  expect(button.className).toContain(HIT_AREA_24);
  expect(button.className).toMatch(/(^| )(relative|absolute)( |$)/);
});
