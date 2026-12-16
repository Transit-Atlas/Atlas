import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter, Link, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PagePerAddress from '../../components/PagePerAddress';
import { AGENCY_DATA_SCRIPT_ID } from '../../../shared/agencyPages/page';
import { AGENCY_INDEX_DATA_SCRIPT_ID } from '../../../shared/agencyIndex';
import AgencyPage from '../AgencyPage';
import AgenciesIndexPage from '../AgenciesIndexPage';
import { devAgencyPageData } from '../agencyPageDevData';
import { devAgencyIndexData } from '../agenciesIndexDevData';

// CIV-6157: the site serves each page's numbers in its own HTML. A link inside Atlas doesn't load that HTML, so the page used to
// keep the first agency, or say it was not found.
const APP = '/assets/index-abc.js';
const html = (id: string, data: unknown, app = APP) =>
  `<!doctype html><html><head><script type="module" crossorigin src="${app}"></script></head><body><div id="root"></div><script type="application/json" id="${id}">${JSON.stringify(data).replace(/</g, '\\u003c')}</script></body></html>`;
const served = (slug: string, app?: string) => html(AGENCY_DATA_SCRIPT_ID, devAgencyPageData(slug), app);
const h1 = () => document.querySelector('h1')?.textContent;
const titleOf = (slug: string) => devAgencyPageData(slug)!.agency.name;

let pages: Record<string, string | { redirectsTo: string } | undefined>;
const asked: string[] = [];
const reload = vi.hoisted(() => vi.fn());
vi.mock('../../lib/loadedPath', async real => ({ ...(await real<object>()), loadInFull: reload }));

function openAt(path: string, embedded: { id: string; data: unknown }) {
  window.history.replaceState(null, '', path);
  document.head.innerHTML = `<script type="module" src="${APP}"></script>`;
  document.body.innerHTML = `<script type="application/json" id="${embedded.id}"></script>`;
  document.getElementById(embedded.id)!.textContent = JSON.stringify(embedded.data);
  render(
    <BrowserRouter>
      {['ttc', 'gcrta', 'miway', 'moved', 'nosuch'].map(s => <Link key={s} to={`/agencies/${s}`}>go {s}</Link>)}
      <Link to="/agencies">go list</Link>
      <Routes>
        <Route path="/agencies/:slug" element={<PagePerAddress><AgencyPage /></PagePerAddress>} />
        <Route path="/agencies" element={<AgenciesIndexPage />} />
      </Routes>
    </BrowserRouter>,
  );
}
const go = (name: string) => fireEvent.click(screen.getByText(`go ${name}`));

beforeEach(() => {
  vi.stubEnv('DEV', false);
  asked.length = 0;
  pages = { '/agencies/gcrta': served('gcrta'), '/agencies': html(AGENCY_INDEX_DATA_SCRIPT_ID, devAgencyIndexData()) };
  vi.stubGlobal('fetch', vi.fn(async (path: string) => {
    asked.push(path);
    const page = pages[path];
    return typeof page === 'string' ? new Response(page) : page ? new Response(served(page.redirectsTo)) : new Response('', { status: 404 });
  }));
});
afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.unstubAllGlobals(); vi.restoreAllMocks(); reload.mockClear(); document.head.innerHTML = ''; document.body.innerHTML = ''; });

describe('a page reached by a link inside Atlas shows its own data (CIV-6157)', () => {
  it('goes from one agency to another and back, reading each page once', async () => {
    openAt('/agencies/ttc', { id: AGENCY_DATA_SCRIPT_ID, data: devAgencyPageData('ttc') });
    const first = h1();
    expect(first).toBeTruthy();
    go('gcrta');
    // Never the first agency under the second one's address, and never "not found" while it loads.
    expect(h1()).toBeUndefined();
    await waitFor(() => expect(h1()).toBe(titleOf('gcrta')));
    go('ttc');
    expect(h1()).toBe(first);
    go('gcrta');
    expect(h1()).toBe(titleOf('gcrta'));
    expect(asked).toEqual(['/agencies/gcrta']);
    expect(reload).not.toHaveBeenCalled();
  });

  it('opens the agency list from an agency page', async () => {
    openAt('/agencies/ttc', { id: AGENCY_DATA_SCRIPT_ID, data: devAgencyPageData('ttc') });
    go('list');
    await waitFor(() => expect(document.querySelectorAll('a[href^="/agencies/"]').length).toBeGreaterThan(50));
    expect(reload).not.toHaveBeenCalled();
  });

  it('loads the page in full when it can\'t be read here: missing, moved to another address, or from a newer deploy', async () => {
    pages['/agencies/moved'] = { redirectsTo: 'gcrta' };
    pages['/agencies/miway'] = served('miway', '/assets/index-new.js');
    for (const slug of ['nosuch', 'moved', 'miway']) {
      openAt('/agencies/ttc', { id: AGENCY_DATA_SCRIPT_ID, data: devAgencyPageData('ttc') });
      go(slug);
      await waitFor(() => expect(reload, slug).toHaveBeenCalledTimes(1));
      expect(h1(), slug).toBeUndefined();
      reload.mockClear();
      cleanup();
    }
  });
});
