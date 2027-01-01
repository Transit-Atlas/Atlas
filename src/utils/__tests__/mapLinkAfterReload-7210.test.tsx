// @vitest-environment jsdom
import { lazy, Suspense } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ErrorBoundary from '../../components/ErrorBoundary';
import { watchForMissingCode } from '../appUpdate';
import { dropKeptMapLink, keepMapLink, noteMapLink, readKeptMapLink } from '../mapLinkAfterReload';
import { HISTORY_PATH, HOME_PATH } from '../../../shared/rules/paths';
import { MAP_ERROR_TEXT, RETRY_LABEL } from '../../../shared/noticeCopy';

const MAP_LINK = '?lat=43.65&lon=-79.38&z=12.00&day=Saturday&route=ttc::510&agencies=ttc';
const at = (address: string) => window.history.replaceState(null, '', address);

beforeEach(() => { sessionStorage.clear(); vi.spyOn(console, 'error').mockImplementation(() => {}); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe("the map's link when the page loads itself again on History (CIV-7210)", () => {
  it('keeps the route, day and agency filter for that one load, at the place the map is at now', () => {
    noteMapLink(MAP_LINK);
    at(`${HISTORY_PATH}?lat=43.70&lon=-79.40&z=13.00&h=all`);
    keepMapLink();
    const kept = readKeptMapLink();
    const params = new URLSearchParams(kept ?? '');
    expect([params.get('route'), params.get('day'), params.get('agencies'), params.get('h')]).toEqual(['ttc::510', 'Saturday', 'ttc', null]);
    expect([params.get('lat'), params.get('lon'), params.get('z')].map(Number)).toEqual([43.7, -79.4, 13]);
    dropKeptMapLink(kept);
    expect(readKeptMapLink()).toBeNull();
  });
  it('is kept again when the file is still missing after the load', () => {
    at(HISTORY_PATH);
    dropKeptMapLink(MAP_LINK);
    keepMapLink();
    expect(readKeptMapLink()).toContain('day=Saturday');
  });
  it('leaves every other page alone', () => {
    noteMapLink(MAP_LINK);
    at('/changelog');
    keepMapLink();
    at(HISTORY_PATH);
    expect(readKeptMapLink()).toBeNull();
    keepMapLink();
    at(HOME_PATH);
    expect(readKeptMapLink()).toBeNull();
  });
});

describe("Retry on the map's own error (CIV-7210)", () => {
  watchForMissingCode();
  const show = (error: Error, reload: () => void) => {
    const Broken = lazy(() => Promise.reject(error));
    render(<ErrorBoundary label={MAP_ERROR_TEXT} reload={reload}><Suspense fallback={null}><Broken /></Suspense></ErrorBoundary>);
  };
  it('loads the page again when a code file is missing', async () => {
    const reload = vi.fn();
    const gone = new Error('Failed to fetch dynamically imported module');
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: gone }));
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    show(gone, reload);
    fireEvent.click(await screen.findByRole('button', { name: RETRY_LABEL }));
    expect(reload).toHaveBeenCalledTimes(1);
  });
  it("draws the view again for the view's own fault", async () => {
    const reload = vi.fn();
    show(new Error('a fault in the view'), reload);
    fireEvent.click(await screen.findByRole('button', { name: RETRY_LABEL }));
    expect(reload).not.toHaveBeenCalled();
  });
});
