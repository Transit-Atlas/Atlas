import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AtlasLogo from '../AtlasLogo';
import ModeTab from '../ModeTab';
import { ATLAS_HOME_LABEL, ATLAS_HOME_PURPOSE, HISTORY_BUTTON_ACTIVE_LABEL, MORE_APPS_LABEL } from '../../../shared/noticeCopy';

/**
 * CIV-3838 (axe label-content-name-mismatch, "serious", on every page): the map logo, the Live and History tabs and the
 * routes/agencies in view pills had spoken names that didn't contain their visible words ("Atlas home" beside "Atlas
 * Internal by Civic Minds"; "Live" beside "Live 9"; "264 routes in view" beside the text "264routes"). A screen reader user
 * (and the phone's More button, which said "More Atlas apps" beside the mode it shows) who says what they see ("click Live 9") couldn't reach them. Each spoken name now holds its visible text.
 */
const words = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
/** The text a sighted user reads: the element's text, without parts hidden from screen readers. */
function visibleText(el: Element): string {
  const clone = el.cloneNode(true) as Element;
  clone.querySelectorAll('[aria-hidden="true"]').forEach(n => n.remove());
  return words(clone.textContent);
}
const expectNameHoldsText = (el: Element) => {
  const text = visibleText(el);
  expect(text.length).toBeGreaterThan(0);
  expect(words(el.getAttribute('aria-label'))).toContain(text);
};

describe("buttons' spoken names hold their visible words (CIV-3838)", () => {
  // The bar tab shows its words only on a wide screen (NARROW_TOP_BAR_QUERY collapses it). jsdom 31.2 answers
  // matchMedia, at its 1024px default width, so the test pins a wide screen rather than relying on jsdom having none.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', (media: string) => ({
      matches: false, media, onchange: null,
      addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, dispatchEvent: () => false,
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('the map logo says its wordmark, then what it does', () => {
    render(<AtlasLogo ariaLabel={ATLAS_HOME_LABEL} purpose={ATLAS_HOME_PURPOSE} onClick={() => {}} />);
    const logo = screen.getByRole('button');
    expectNameHoldsText(logo);
    expect(words(logo.getAttribute('aria-label'))).toMatch(new RegExp(`, ${ATLAS_HOME_PURPOSE}$`));
    // The icon alone (phone search open) keeps the plain name.
    render(<AtlasLogo ariaLabel={ATLAS_HOME_LABEL} purpose={ATLAS_HOME_PURPOSE} hideWordmark onClick={() => {}} />);
    expect(screen.getAllByRole('button')[1].getAttribute('aria-label')).toBe(ATLAS_HOME_LABEL);
  });

  it.each(['bar', 'menu'] as const)('a %s tab with a count says the word and the count', variant => {
    render(<ModeTab variant={variant} label="Live" extra={9} ariaLabel="Live" active={false} onClick={() => {}} />);
    const tab = screen.getByRole('button');
    expectNameHoldsText(tab);
    expect(tab.getAttribute('aria-label')).toBe('Live 9');
  });

  it("History's open tab starts with its words, then where it goes", () => {
    render(<ModeTab label="History" extra="39+" ariaLabel={HISTORY_BUTTON_ACTIVE_LABEL} active onClick={() => {}} />);
    const tab = screen.getByRole('button');
    expectNameHoldsText(tab);
    expect(tab.getAttribute('aria-label')).toBe(`History 39+, ${HISTORY_BUTTON_ACTIVE_LABEL}`);
  });

  it("the phone's More button starts with the mode it shows, then what it opens", () => {
    render(<ModeTab variant="menu-trigger" label="History" ariaLabel={MORE_APPS_LABEL} expanded={false} active onClick={() => {}} />);
    const button = screen.getByRole('button');
    expectNameHoldsText(button);
    expect(button.getAttribute('aria-label')).toBe(`History, ${MORE_APPS_LABEL}`);
  });

  it('the in-view pills read "264 routes", with a space between the count and the word', () => {
    const src = readFileSync(join(import.meta.dirname, '..', '..', 'apps', 'intervalView', 'MapFooterRow.tsx'), 'utf8');
    for (const noun of ['mapContextRouteCount', 'mapContextAgencyCount']) {
      expect(src).toMatch(new RegExp(`aria-label=\\{\`\\$\\{countOf\\(${noun} \\?\\? 0, [^)]*\\)\\} in view\`\\}`));
      expect(src).toMatch(new RegExp(`\\{countText\\(${noun} \\?\\? 0\\)\\}</span>\\s*\\{' '\\}\\s*<span`));
    }
  });
});
