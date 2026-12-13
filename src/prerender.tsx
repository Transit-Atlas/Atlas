/**
 * Build-time entry: renders the static pages to HTML so their text is in the served file.
 * Built with `vite build --ssr` (same mode and flags as the site) and used by
 * scripts/prerender-routes.ts. Never loaded in the browser.
 */
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { StaticRouter } from 'react-router';
import { FEATURE_ROUTES, ATLAS_MODE, seoFlags, FEATURES } from '../shared/config';
import type { AgencyPageData } from '../shared/agencyPages';
import type { SeoFlags } from '../shared/seo';
import AboutDocsPage from './pages/AboutDocsPage';
import AboutPage from './pages/AboutPage';
import PlannersPage from './pages/PlannersPage';
import ResearchersPage from './pages/ResearchersPage';
import LegalPage from './pages/LegalPage';
import ResearchPage from './apps/ResearchPage';
import AgencyPage from './pages/AgencyPage';
import AreaPage from './pages/AreaPage';
import type { AreaPageData } from '../shared/areaPages';
import RegionPage from './pages/RegionPage';
import type { RegionPageData } from '../shared/regionPages';
import AgenciesIndexPage from './pages/AgenciesIndexPage';
import { agencyNames } from '../shared/agencyName';
import type { AgencyIndexData } from '../shared/agencyIndex';
import { ABOUT_PATH, AGENCY_INDEX_PATH, agencyPagePath, areaPagePath, DOCS_PATH, PLANNERS_PATH, PRIVACY_PATH, regionPagePath, RESEARCHERS_PATH, TERMS_PATH } from '../shared/pagePaths';
import HomeStatic from './HomeStatic';

const PAGES: Record<string, () => ReactElement> = {
  [ABOUT_PATH]: () => <AboutPage />,
  [DOCS_PATH]: () => <AboutDocsPage />,
  [PLANNERS_PATH]: () => <PlannersPage />,
  [RESEARCHERS_PATH]: () => <ResearchersPage />,
  [PRIVACY_PATH]: () => <LegalPage document="privacy" />,
  [TERMS_PATH]: () => <LegalPage document="terms" />,
  [FEATURE_ROUTES.research]: () => <ResearchPage />,
};

export const BUILD_MODE = ATLAS_MODE;

export const BUILD_FLAGS: SeoFlags = seoFlags();

/** The Live report pages are in this build (their link-preview pages are written by scripts/prerender-routes.ts). */
export const BUILD_LIVE_REPORTS = FEATURES.liveReports;

/** A Live link preview's agency name: the short name the Live pages use (useLiveAgencyName), or the address as written. */
export function liveAgencyShortName(agency: { name: string; cities?: string[]; displayArea?: string } | undefined, slug: string): string {
  return agency ? agencyNames(agency).name : slug;
}

export function renderPage(path: string): string {
  const page = PAGES[path];
  if (!page) throw new Error(`No prerender page registered for ${path}`);
  return renderToString(<StaticRouter location={path}>{page()}</StaticRouter>);
}

export const PRERENDER_PATHS = Object.keys(PAGES);

/** #1522: the home page's static text (the map replaces it on mount). */
export function renderHome(): string {
  return renderToString(<StaticRouter location="/"><HomeStatic /></StaticRouter>);
}

export function renderAgencyPage(data: AgencyPageData): string {
  return renderToString(<StaticRouter location={agencyPagePath(data.agency.slug)}><AgencyPage data={data} /></StaticRouter>);
}

export function renderAreaPage(data: AreaPageData): string {
  return renderToString(<StaticRouter location={areaPagePath(data.area.slug)}><AreaPage data={data} /></StaticRouter>);
}

export function renderRegionPage(data: RegionPageData): string {
  return renderToString(<StaticRouter location={regionPagePath(data.region.name)}><RegionPage data={data} /></StaticRouter>);
}

export function renderAgencyIndex(data: AgencyIndexData): string {
  return renderToString(<StaticRouter location={AGENCY_INDEX_PATH}><AgenciesIndexPage data={data} /></StaticRouter>);
}
