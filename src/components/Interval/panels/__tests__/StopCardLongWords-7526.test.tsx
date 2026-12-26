// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { StopCard } from '../StopCard';
import { CARD_ROW_WRAPS, CARD_WRAPPED_WORDS } from '../../cardUi/cardStyles';
import type { StopRoute } from '../../../../../shared/stopRoutes';

// CIV-7526: at Humber Loop overnight, the 501's "8 trips from 2–4 AM and 5–6 AM" printed over "Queen": the words could neither wrap nor drop to the
// next line, and the name's box could shrink to nothing under them. jsdom has no layout, so this reads what lets the row wrap.
const route = (shortName: string, name: string, text: string): StopRoute => ({
  shortName, agencyName: 'TTC', longName: name, branches: [],
  label: { text: `${shortName} — ${name}`, primary: shortName, secondary: name } as never,
  noNumber: { rKey: `ttc::${shortName}`, text },
});
const LONG = '8 trips from 2–4 AM and 5–6 AM';
const show = () => {
  const routes = [route('66', 'Prince Edward', 'Runs only from 5–6 AM'), route('501', 'Queen', LONG)];
  render(
    <StopCard
      currentStop={{ stopName: 'Humber Loop at the Queensway' } as never}
      setSelectedStop={vi.fn()} setSelectedRoute={vi.fn()}
      stopAgencies={['TTC']} stopAgencyFilter={null} setStopAgencyFilter={vi.fn()}
      filteredStopRoutes={routes} stopRoutes={routes} period="overnight" nearbyConnections={[]}
    />,
  );
  const words = screen.getByText(LONG), row = words.parentElement!;
  return { words, row, name: row.firstElementChild! };
};

describe('stop card rows with long words (CIV-7526)', () => {
  it('drops the words under the route\'s name, at the right, when they don\'t fit beside it', () => {
    const { words, row } = show();
    for (const c of CARD_ROW_WRAPS.split(' ')) expect(row.classList).toContain(c);
    expect(words.classList).toContain(CARD_WRAPPED_WORDS);
  });
  it('never lets the name\'s box shrink under its longest word, or the words run past the card', () => {
    const { words, name } = show();
    expect(name.classList).toContain('min-w-min');
    expect(name.classList).not.toContain('min-w-0');
    // A percentage width on the button would count as no width when the browser works out the longest word.
    expect(name.querySelector('button')!.classList).not.toContain('w-full');
    expect(words.classList).not.toContain('whitespace-nowrap');
  });
});
