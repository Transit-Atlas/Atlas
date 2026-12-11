import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { PageMapOverlayProvider, usePageMapOverlay } from '../context/PageMapOverlay';
import { ViewLoadingPill } from '../components/ViewLoadingPanel';
import { loadingText } from '../../shared/noticeCopy';
import { PAGE_NAMES } from '../../shared/pageNames';

// CIV-3216: Studio's cold open hands its loading words to the map's loading pill instead of showing a card.
function PillWords() {
  return <div data-testid="pill">{usePageMapOverlay().pageLoading ?? ''}</div>;
}

describe('ViewLoadingPill', () => {
  it('sets the map pill words while mounted and clears them after', () => {
    const { rerender, container } = render(<PageMapOverlayProvider><ViewLoadingPill what={PAGE_NAMES.studio} /><PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe(loadingText(PAGE_NAMES.studio));
    expect(container.querySelector('[data-panel]')).toBeNull();
    rerender(<PageMapOverlayProvider><PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe('');
  });

  // CIV-4419: Studio's code and its agency list can load at once; both share the one pill, and one finishing leaves the other.
  it('keeps the other loading words when one of two finishes', () => {
    const studio = <ViewLoadingPill key="studio" what={PAGE_NAMES.studio} />;
    const map = <ViewLoadingPill key="map" what="map" />;
    const { rerender } = render(<PageMapOverlayProvider>{studio}{map}<PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe(loadingText('map'));
    rerender(<PageMapOverlayProvider>{studio}<PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe(loadingText(PAGE_NAMES.studio));
    rerender(<PageMapOverlayProvider>{map}<PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe(loadingText('map'));
    rerender(<PageMapOverlayProvider><PillWords /></PageMapOverlayProvider>);
    expect(screen.getByTestId('pill').textContent).toBe('');
  });

  // CIV-4705: the agency list loading and a mode still catching up to the address (switching into Studio) show only in the
  // map's own pill, on every map, never in a mid-screen pill.
  it("puts every map's agency-list and mode-switch loading in the map's own pill", () => {
    const app = readFileSync(resolve(__dirname, '../App.tsx'), 'utf8');
    expect(app).toContain(`{(agenciesLoadState === 'loading' || modeCatchingUp) && <ViewLoadingPill what="map" />}`);
    expect(app).not.toMatch(/MAP_STATUS_SLOT[^\n]*\n[^\n]*loadingText\(/);
  });

  // CIV-4705 (Ryan: "IN STUDIO THE FUCKING LOADING PILL IS STILL NOT IN THE RIGHT PLACR"): Studio's pages said "Loading…"
  // in a sidebar card at the top left. Every Studio loading state goes through ViewLoadingPill, the map's own pill in its
  // shared bottom-right slot; no Studio file draws a loading card, its own pill or its own loading words.
  it('lets no Studio page show loading anywhere but the map pill', () => {
    const dir = resolve(__dirname, '../apps/studio');
    const walk = (d: string): string[] => readdirSync(d).flatMap(n => {
      const p = join(d, n);
      if (statSync(p).isDirectory()) return n === '__tests__' ? [] : walk(p);
      return /\.tsx?$/.test(n) ? [p] : [];
    });
    const files = walk(dir);
    expect(files.length).toBeGreaterThan(0);
    const offending = files.flatMap(f => {
      const text = readFileSync(f, 'utf8');
      return [
        /<ViewLoadingPanel\b|import\s+ViewLoadingPanel\b/.test(text) && 'ViewLoadingPanel (a card)',
        /\bMapLoadingPill\b/.test(text) && 'its own MapLoadingPill',
        /kind=["']loading["']/.test(text) && 'a loading PanelEmpty',
        /\bloadingText\(/.test(text) && 'its own loading words',
      ].filter(Boolean).map(what => `${f.slice(dir.length + 1)}: ${what}`);
    });
    expect(offending).toEqual([]);
    expect(files.some(f => /<ViewLoadingPill\b/.test(readFileSync(f, 'utf8')))).toBe(true);
  });
  // CIV-4705: while a page's loading words show, the faded counts row takes no room, so the pill ends where the map's does.
  it("keeps the hidden counts row from pushing a page's loading pill left", () => {
    const row = readFileSync(resolve(__dirname, '../apps/intervalView/MapFooterRow.tsx'), 'utf8');
    expect(row).toContain("${(pagePill || pageLoading) && !(countsRowShown || liveRowOn) ? 'hidden' : ''}");
  });
});
