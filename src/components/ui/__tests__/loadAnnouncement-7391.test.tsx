// CIV-7391: loading and failed loads were silent to a screen reader.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import PageLoadState from '../PageLoadState';
import PanelEmpty from '../PanelEmpty';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('a page’s loading line starts as an empty status, then says its words, and its failed line is an alert', () => {
  const { rerender } = render(<PageLoadState state="loading" what="agencies" loading="Loading agencies" onRetry={() => {}} />);
  // A reader skips words that are already there when the status appears, so they come after it.
  expect(screen.getByRole('status').textContent).toBe('');
  act(() => { vi.advanceTimersByTime(600); });
  expect(screen.getByRole('status').textContent).toBe('Loading agencies');
  // The words on screen show at once, and a reader gets them once, from the status.
  expect(screen.getAllByText('Loading agencies').filter(el => !el.closest('[aria-hidden]'))).toHaveLength(1);
  // Inside aria-busy a reader holds back the news.
  expect(screen.getByRole('status').closest('[aria-busy="true"]')).toBeNull();
  rerender(<PageLoadState state="error" what="agencies" failed="Could not load" onRetry={() => {}} />);
  expect(screen.getByRole('alert').textContent).toBe('Could not load');
});

it('the map’s loading pill says its words the same way, while loading too, not only when Live is down', () => {
  const row = readFileSync(resolve(__dirname, '../../../apps/intervalView/MapFooterRow.tsx'), 'utf8');
  const pill = row.slice(row.indexOf('function MapLoadingPill'));
  expect(pill).toContain('<Announcement text={spoken} />');
  expect(pill).not.toContain('role="status"');
});

it('a card’s loading line starts as an empty status, and its failed line is an alert', () => {
  const { rerender } = render(<PanelEmpty kind="loading">Loading route…</PanelEmpty>);
  expect(screen.getByRole('status').textContent).toBe('');
  act(() => { vi.advanceTimersByTime(600); });
  expect(screen.getByRole('status').textContent).toBe('Loading route…');
  expect(screen.getAllByText('Loading route…').filter(el => !el.closest('[aria-hidden]'))).toHaveLength(1);
  rerender(<PanelEmpty kind="error">This route couldn’t load.</PanelEmpty>);
  expect(screen.getByRole('alert').textContent).toBe('This route couldn’t load.');
  rerender(<PanelEmpty>No routes.</PanelEmpty>);
  expect(screen.queryByRole('alert')).toBeNull();
});

it('the count of agencies that couldn’t load is read out too', () => {
  const row = readFileSync(resolve(__dirname, '../../../apps/intervalView/MapFooterRow.tsx'), 'utf8');
  expect(row).toContain('{failedSlugs.size > 0 && <Announcement text={networksFailedText(failedSlugs.size)} />}');
});
