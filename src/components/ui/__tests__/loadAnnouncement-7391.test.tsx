// CIV-7391: loading and failed loads were silent to a screen reader.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import PageLoadState from '../PageLoadState';

it('a page’s loading line is a status and its failed line an alert', () => {
  const { rerender } = render(<PageLoadState state="loading" what="agencies" loading="Loading agencies" onRetry={() => {}} />);
  expect(screen.getByRole('status').textContent).toBe('Loading agencies');
  rerender(<PageLoadState state="error" what="agencies" failed="Could not load" onRetry={() => {}} />);
  expect(screen.getByRole('alert').textContent).toBe('Could not load');
});

it('the map’s loading pill is a status while loading too, not only when Live is down', () => {
  const row = readFileSync(resolve(__dirname, '../../../apps/intervalView/MapFooterRow.tsx'), 'utf8');
  expect(row).toContain('<div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`} role="status">');
});
