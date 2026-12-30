// CIV-7391: the chooser's rows carry their frequency for a screen reader, not on screen.
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import { routeLabels } from '../../../../shared/format';
import { headwayEvery } from '../../../utils/headwayText';
import { DisambiguationPanel } from '../panels/DisambiguationPanel';

it('says each row’s frequency in hidden words', () => {
  const route = { key: 'x::1', shortName: '1', label: routeLabels({ shortName: '1', longName: 'Main' }), longName: 'Main', agencyName: 'X', color: '#000', frequency: headwayEvery(10) };
  render(<DisambiguationPanel disambigDetails={[route]} setSelectedRoute={() => {}} setDisambiguationRoutes={() => {}} />);
  expect(screen.getByText(headwayEvery(10))).toHaveClass('sr-only');
});
