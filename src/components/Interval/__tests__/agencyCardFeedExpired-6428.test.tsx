import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import type { Agency } from '../../../App';
import { AgencyCard } from '../AgencyCard';
import { expiredFeedNotice } from '../../../../shared/noticeCopy';
import { routeCardFeedDates } from '../../../../shared/routeCardRoute';

// CIV-6428 (Atlas-Internal#1945): the agency card shows the expired-feed notice the route card shows (rules-map: "an agency with
// an expired feed stays listed with a notice"), in the same words, on every map that uses the shared card.
const agency = (lastFeedExpiry: string) => ({ slug: 'zz-ended', name: 'Ended Transit', region: 'Ontario', center: [43, -79], url: '', lastFeedExpiry, timezone: 'America/Toronto' }) as unknown as Agency;
const card = (a: Agency, onInfoOpen?: () => void) => render(
  <AgencyCard agency={a} layers={{}} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()}
    hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}} onClose={() => {}} onInfoOpen={onInfoOpen} />,
);

describe('agency card: expired feed (CIV-6428)', () => {
  it.each([['with an info panel', vi.fn()], ['without an info panel', undefined]])('says the schedule ended %s', (_l, onInfoOpen) => {
    const ended = agency('20261201');
    card(ended, onInfoOpen);
    const { expDateStr } = routeCardFeedDates(ended);
    expect(screen.getByTestId('agency-card-feed-expired').textContent).toContain(expiredFeedNotice('Ended Transit', expDateStr));
  });

  it('says nothing while the feed runs', () => {
    card(agency('20991231'), vi.fn());
    expect(screen.queryByTestId('agency-card-feed-expired')).toBeNull();
  });

  it('shows every notice as the main map does, and one line with oneNotice (CIV-6048)', () => {
    const both = { ...agency('20261201'), overrideNote: 'A correction.' } as unknown as Agency;
    const all = card(both, vi.fn());
    expect(screen.getAllByText(/schedule ended|corrected/i)).toHaveLength(2);
    all.unmount();
    render(
      <AgencyCard agency={both} layers={{}} day="Weekday" period="midday" maxHeadway={Infinity} selectedModes={new Set()}
        hideSpan={false} hideLimitedService={false} onRouteSelect={() => {}} onInfoOpen={vi.fn()} oneNotice />,
    );
    expect(screen.getAllByText(/schedule ended|corrected/i)).toHaveLength(1);
    expect(screen.getByTestId('agency-card-feed-expired')).toBeTruthy();
  });

  it('reads the route card\'s own rule and words, not a copy', () => {
    const src = readFileSync('src/components/Interval/AgencyCard.tsx', 'utf8');
    expect(src).toMatch(/routeCardFeedDates\(agency\)/);
    expect(src).toMatch(/expiredFeedNotice\(agency\.name, expDateStr/);
    expect(src).toMatch(/routeNoticeLearnMore\(expiredCode/);
  });
});
