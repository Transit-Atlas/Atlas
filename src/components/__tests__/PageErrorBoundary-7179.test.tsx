// @vitest-environment jsdom
import { lazy, Suspense } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PageErrorBoundary from '../PageErrorBoundary';
import { reloadIfCodeMissing, watchForMissingCode } from '../../utils/appUpdate';
import { RETRY_LABEL, VIEW_ERROR_TEXT } from '../../../shared/noticeCopy';

const Gone = lazy(() => Promise.reject(new Error('Failed to fetch dynamically imported module')));
const reload = vi.fn();
const site = () => render(
  <MemoryRouter initialEntries={['/changelog']}>
    <Link to="/about">elsewhere</Link>
    <PageErrorBoundary reload={reload}>
      <Suspense fallback={null}>
        <Routes>
          <Route path="/changelog" element={<Gone />} />
          <Route path="/about" element={<p>About page</p>} />
        </Routes>
      </Suspense>
    </PageErrorBoundary>
  </MemoryRouter>,
);

describe('a page whose code file is missing (CIV-7179)', () => {
  beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}); reload.mockClear(); });
  afterEach(() => { cleanup(); vi.restoreAllMocks(); });

  it('says the view could not load, and Retry loads the address again', async () => {
    site();
    expect(await screen.findByText(VIEW_ERROR_TEXT)).toBeTruthy();
    expect(reload).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: RETRY_LABEL }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('goes away when the visitor opens another page', async () => {
    site();
    await screen.findByText(VIEW_ERROR_TEXT);
    fireEvent.click(screen.getByText('elsewhere'));
    expect(await screen.findByText('About page')).toBeTruthy();
    expect(screen.queryByText(VIEW_ERROR_TEXT)).toBeNull();
  });
});

describe('which errors load the page again (CIV-7179)', () => {
  it('only one a view caught from a missing code file, never the file going missing by itself', async () => {
    sessionStorage.clear();
    vi.stubGlobal('__ATLAS_BUILD_ID__', 'old-sha');
    reload.mockClear();
    const latest = () => Promise.resolve('new-sha');
    watchForMissingCode();
    const missing = new Error('Failed to fetch dynamically imported module');
    window.dispatchEvent(Object.assign(new Event('vite:preloadError'), { payload: missing }));
    await Promise.resolve();
    expect(reload).not.toHaveBeenCalled();
    reloadIfCodeMissing(new Error('a fault in the view'), reload, latest);
    await new Promise(r => setTimeout(r));
    expect(reload).not.toHaveBeenCalled();
    reloadIfCodeMissing(missing, reload, latest);
    await vi.waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    vi.unstubAllGlobals();
  });
});
