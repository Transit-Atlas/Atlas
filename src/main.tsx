import { parseLivePath, parsePageSlug } from '../shared/urlSchema';
import './lib/loadedPath';
import React from 'react';
import { DIAGNOSTICS_PERFORMANCE_PATH } from '../shared/internalPages';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router';
import App from './App';
import NotFoundPage from './pages/NotFoundPage';
import './styles/index.css';
import { FEATURES, FEATURE_ROUTES } from '../shared/config';
import AnalyticsConsent from './components/AnalyticsConsent';
import { loadErrorReports } from './lib/errorReports';
import { runAfterLoad } from './lib/afterLoad';
import { startAnalytics } from './lib/startAnalytics';
import { ColorVisionProvider } from './context/ColorVisionContext';
import { RETIRED_APP_PATHS } from '../shared/appGate';
import RouteTracker from './components/RouteTracker';
import RouteSeo from './components/RouteSeo';
import PagePerAddress from './components/PagePerAddress';
import ScrollToTop from './components/ScrollToTop';
import { parseStudioPath, studioLiveFromRetiredTool } from '../shared/studioAgencies';
import { INTERNAL_FEATURES_PATH, INTERNAL_ROADMAP_PATH, STUDIO_COVERAGE_OLD_PATH, STUDIO_STATUS_OLD_PATH, STUDIO_SCHEDULES_PATH, STUDIO_SCHEDULE_TYPO_PATH, NIGHT_APP_PATH, DOCS_OLD_PATH, HOME_PATH } from '../shared/rules/paths';
import HomeRemount from './components/HomeRemount';
import HomeHold from './components/HomeHold';
import { trackKeyboardFocus } from './lib/keyboardFocus';
import { RESEARCH_DRAFTS } from './apps/researchDrafts';
import { findSeoRoute } from '../shared/seo';
import { stripUtmAfterLoad } from './utils/stripUtm';
import { ABOUT_PATH, AGENCY_INDEX_PATH, AGENCY_PATH_PREFIX, OLD_AGENCY_PATH_PREFIX, AREA_PATH_PREFIX, CHANGELOG_PATH, DOCS_PATH, LIVE_PATH, PLANNERS_PATH, PRIVACY_PATH, REGION_PATH_PREFIX, RESEARCHERS_PATH, TERMS_PATH } from '../shared/pagePaths';

// CIV-4934: the text pages load their own code when opened, so the map's first load doesn't carry them.
const LegalPage = React.lazy(() => import('./pages/LegalPage'));
const AboutDocsPage = React.lazy(() => import('./pages/AboutDocsPage'));
const AboutPage = React.lazy(() => import('./pages/AboutPage'));
const PlannersPage = React.lazy(() => import('./pages/PlannersPage'));
const ResearchersPage = React.lazy(() => import('./pages/ResearchersPage'));
const ProductPage = React.lazy(() => import('./pages/ProductPage'));
const ChangelogPage = React.lazy(() => import('./pages/ChangelogPage'));
const AgencyPage = React.lazy(() => import('./pages/AgencyPage'));
const LiveRoutePage = React.lazy(() => import('./apps/live/LiveRoutePage'));
const LiveAgencyPage = React.lazy(() => import('./apps/live/LiveAgencyPage'));
const ResearchPage = React.lazy(() => import('./apps/ResearchPage'));
const AreaPage = React.lazy(() => import('./pages/AreaPage'));
const RegionPage = React.lazy(() => import('./pages/RegionPage'));
const AgenciesIndexPage = React.lazy(() => import('./pages/AgenciesIndexPage'));
// Studio is local only (FEATURES.studio is the dev server); the DEV check keeps its page out of deployed bundles entirely.
const InternalHomePage = import.meta.env.DEV ? React.lazy(() => import('./pages/InternalHomePage')) : () => null;
const StudioCoveragePage = import.meta.env.DEV ? React.lazy(() => import('./pages/StudioCoveragePage')) : () => null;
const McpDocsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpDocsPage')) : () => null;
const McpSetupPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpSetupPage')) : () => null;
const McpGeneratePage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpGeneratePage')) : () => null;
const McpUsersPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpUsersPage')) : () => null;
const McpAnalyticsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpAnalyticsPage')) : () => null;
const McpQuestionsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpQuestionsPage')) : () => null;
const McpTestingPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpTestingPage')) : () => null;
const McpAnalyticsCombinedPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpAnalyticsCombinedPage')) : () => null;
const McpToolsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/McpToolsPage')) : () => null;
const AnalyticsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/AnalyticsPage')) : () => null;
const BuildStatsPage = import.meta.env.DEV ? React.lazy(() => import('./pages/BuildStatsPage')) : () => null;
const InternalResearchPage = import.meta.env.DEV ? React.lazy(() => import('./pages/InternalResearchPage')) : () => null;
const DiagnosticsPerformancePage = import.meta.env.DEV ? React.lazy(() => import('./pages/DiagnosticsPerformancePage')) : () => null;

/**
 * Night Service moved from /apps/night to /research/night; keep old links and their filters working where the research
 * pages show (the dev server). Elsewhere /research/night doesn't exist, so the old address goes home, as the other retired
 * apps do (CIV-5332, Atlas-Internal#1665); vercel.json does the same on the server.
 */
function NightServiceRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={FEATURES.researchApps ? `${FEATURE_ROUTES.nightService}${search}${hash}` : HOME_PATH} replace />;
}

/**
 * CIV-1922: Studio's Schedule Changes page is now Schedules; its old addresses (/studio/changes/…) open the same place, as
 * does the singular /studio/schedule/… (CIV-4612).
 */
function StudioSchedulesRedirect({ from }: { from: string }) {
  const { pathname, search, hash } = useLocation();
  const rest = pathname.slice(from.length);
  return <Navigate to={`${STUDIO_SCHEDULES_PATH}${rest}${search}${hash}`} replace />;
}

/** CIV-3481: the old Live tool page is retired; its addresses open Studio's Live page for the same agency and route. */
function RetiredLiveToolRedirect() {
  const { pathname, search, hash } = useLocation();
  const agency = parseLivePath(pathname.replace(/\/tool\/?$/, ''))?.agency ?? '';
  return <Navigate to={`${studioLiveFromRetiredTool(agency, search)}${hash}`} replace />;
}

/** The map answers only the addresses the site knows; anything else gets the not-found page. */
function MapOrNotFound() {
  const { pathname } = useLocation();
  // Atlas Studio (CIV-1828) is a view of the map, as History is, and local only, so it has no page entry of its own.
  // Its own addresses (/studio, /studio/live/…, /studio/fleet/…, CIV-1924); any other /studio/… stays not-found.
  const studio = FEATURES.studio && parseStudioPath(pathname) != null;
  // CIV-5082: a map view drafted in Atlas-Editorial (Overnight, Bustang connections) has no page entry either; its address
  // opens the map on the dev server when the checkout drew its panel.
  const draftView = RESEARCH_DRAFTS.some(d => d.mapView && d.href === pathname.replace(/\/$/, ''));
  return findSeoRoute(pathname) || studio || draftView
    // CIV-4933: on "/", the prerendered home text stays over the map until the map's first paint.
    ? <><HomeRemount>{goHome => <App onGoHome={goHome} />}</HomeRemount><HomeHold /></>
    : <NotFoundPage />;
}

/** CIV-4895: an agency page's old address (/agency/<slug>) opens its page at /agencies/<slug>; vercel.json does the same on the server. */
function OldAgencyPageRedirect() {
  const { pathname, search, hash } = useLocation();
  const slug = parsePageSlug(pathname, OLD_AGENCY_PATH_PREFIX) ?? '';
  return <Navigate to={`${AGENCY_PATH_PREFIX}${encodeURIComponent(slug)}${search}${hash}`} replace />;
}

/** /docs is the short address for the Docs page at /about/docs. */
function DocsRedirect() {
  const { search, hash } = useLocation();
  return <Navigate to={`${DOCS_PATH}${search}${hash}`} replace />;
}

// CIV-3836: browser error reports to Sentry, only in production with VITE_SENTRY_DSN set. Errors are held from now;
// the SDK itself arrives after load (CIV-4934).
loadErrorReports();
trackKeyboardFocus();
// CIV-4934: analytics start once the page has loaded. CIV-3192: MCP answer links carry utm tags; the address bar drops
// them once the page view is sent.
runAfterLoad(() => { void startAnalytics().then(() => stripUtmAfterLoad()); });

const rootElement = document.getElementById('root')!;
// A prerendered page already has its text in #root. Keep showing that same HTML while the page's code chunk
// loads, so there is no blank flash (and never a not-found message) before the live page takes over.
const prerenderedHtml = rootElement.innerHTML.trim();

ReactDOM.createRoot(rootElement).render(
  <React.StrictMode>
    <BrowserRouter>
      <ColorVisionProvider>
        <AnalyticsConsent />
        <RouteTracker />
        <RouteSeo />
        <ScrollToTop />
        <React.Suspense fallback={prerenderedHtml ? <div style={{ display: 'contents' }} dangerouslySetInnerHTML={{ __html: prerenderedHtml }} /> : null}>
          <Routes>
          {/* Maintainer-only research page; it is never included in built bundles. */}
          {import.meta.env.DEV && (
            <>
              <Route path={DIAGNOSTICS_PERFORMANCE_PATH} element={<DiagnosticsPerformancePage />} />
              {/* CIV-1550: research stories still being built, for Ryan's review; the list is empty outside the dev server. */}
              {RESEARCH_DRAFTS.map(({ href, Component }) => Component && <Route key={href} path={href} element={<Component />} />)}
            </>
          )}
          {/* Live report pages: on where FEATURES.liveReports is, which includes the dev server (docs/FEATURE_FLAGS.md). */}
          {/* CIV-3481: the old Live tool page is retired; its address opens Studio's Live page (local only, as Studio is). */}
          {FEATURES.studio && <Route path={`${LIVE_PATH}/:agency/tool`} element={<RetiredLiveToolRedirect />} />}
          {FEATURES.liveReports && <Route path={`${LIVE_PATH}/:agency/:route`} element={<LiveRoutePage />} />}
          {FEATURES.liveReports && <Route path={`${LIVE_PATH}/:agency`} element={<LiveAgencyPage />} />}
          {/* Atlas Studio (CIV-1693): local only, on where FEATURES.studio is (docs/FEATURE_FLAGS.md). It is a view of the
              map (App, CIV-1828), so its own address falls through to the map below; the two earlier pages' addresses open it. */}
          {/* CIV-1871: what each agency has, local only; its address only, no link to it yet. */}
          {/* CIV-1872: the local-only home page; its "Internal" tag link and the header's internal links are dev only too. */}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.internal} element={<InternalHomePage />} />}
          {/* CIV-1900: the MCP's internal docs page, linked from /internal. */}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpDocs} element={<McpDocsPage />} />}
          {/* CIV-4287: each AI app's steps for adding the MCP, linked from the MCP page. */}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpSetup} element={<McpSetupPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpGenerate} element={<McpGeneratePage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpUsers} element={<McpUsersPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpAnalytics} element={<McpAnalyticsPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpQuestions} element={<McpQuestionsPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpTesting} element={<McpTestingPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpAnalyticsCombined} element={<McpAnalyticsCombinedPage />} />}
          {/* CIV-4535: the MCP's tool list, linked from the MCP page. */}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.mcpTools} element={<McpToolsPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.analytics} element={<AnalyticsPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.buildStats} element={<BuildStatsPage />} />}
          {FEATURES.internal && <Route path={FEATURE_ROUTES.internalResearch} element={<InternalResearchPage />} />}
          {/* CIV-6110: the feature inventory page is deleted; its Roadmap and earlier Features addresses open the internal home. */}
          {FEATURES.internal && <Route path={INTERNAL_ROADMAP_PATH} element={<Navigate to={FEATURE_ROUTES.internal} replace />} />}
          {FEATURES.internal && <Route path={INTERNAL_FEATURES_PATH} element={<Navigate to={FEATURE_ROUTES.internal} replace />} />}
          {FEATURES.studio && <Route path={FEATURE_ROUTES.studioCoverage} element={<StudioCoveragePage />} />}
          {/* CIV-4301: Live's product page shows where Live shows. */}
          {FEATURES.live && <Route path={FEATURE_ROUTES.liveProduct} element={<ProductPage product="live" />} />}
          {/* CIV-4301: Studio's product page shows where Studio shows. */}
          {FEATURES.studio && <Route path={FEATURE_ROUTES.studioProduct} element={<ProductPage product="studio" />} />}
          {/* CIV-4187: the Status page's old address keeps working. */}
          {FEATURES.studio && <Route path={STUDIO_COVERAGE_OLD_PATH} element={<Navigate to={FEATURE_ROUTES.studioCoverage} replace />} />}
          {FEATURES.studio && <Route path={STUDIO_STATUS_OLD_PATH} element={<Navigate to={FEATURE_ROUTES.studioCoverage} replace />} />}
          {FEATURES.studio && <Route path={FEATURE_ROUTES.studioVehicles} element={<Navigate to={FEATURE_ROUTES.studio} replace />} />}
          {FEATURES.studio && <Route path={`${FEATURE_ROUTES.studioChanges}/*`} element={<StudioSchedulesRedirect from={FEATURE_ROUTES.studioChanges} />} />}
          {FEATURES.studio && <Route path={`${STUDIO_SCHEDULE_TYPO_PATH}/*`} element={<StudioSchedulesRedirect from={STUDIO_SCHEDULE_TYPO_PATH} />} />}
          <Route path={NIGHT_APP_PATH} element={<NightServiceRedirect />} />
          <Route path={DOCS_OLD_PATH} element={<DocsRedirect />} />
          {RETIRED_APP_PATHS.map(path => <Route key={path} path={path} element={<Navigate to={HOME_PATH} replace />} />)}
          <Route path={TERMS_PATH} element={<LegalPage document="terms" />} />
          <Route path={PRIVACY_PATH} element={<LegalPage document="privacy" />} />
          <Route path={DOCS_PATH} element={<AboutDocsPage />} />
          {/* Local only (CIV-1704): FEATURES.plannersLink, docs/FEATURE_FLAGS.md. */}
          {FEATURES.plannersLink && <Route path={PLANNERS_PATH} element={<PlannersPage />} />}
          {/* Local only (CIV-1709): FEATURES.researchersLink, docs/FEATURE_FLAGS.md. */}
          {FEATURES.researchersLink && <Route path={RESEARCHERS_PATH} element={<ResearchersPage />} />}
          {/* CIV-3254: hidden until the tool opens to the public; the same switch as its About card. CIV-4543: its product
              page, and its old address keeps working. */}
          {FEATURES.aiAssistant && <Route path={FEATURE_ROUTES.mcpProduct} element={<ProductPage product="mcp" />} />}
          {FEATURES.aiAssistant && <Route path={FEATURE_ROUTES.studioAi} element={<Navigate to={FEATURE_ROUTES.mcpProduct} replace />} />}
          <Route path={ABOUT_PATH} element={<AboutPage />} />
          {/* On in every build; beta-tagged entries still show only on beta. */}
          <Route path={CHANGELOG_PATH} element={<ChangelogPage />} />
          <Route path={`${AGENCY_PATH_PREFIX}:slug`} element={<PagePerAddress><AgencyPage /></PagePerAddress>} />
          <Route path={`${OLD_AGENCY_PATH_PREFIX}:slug`} element={<OldAgencyPageRedirect />} />
          {FEATURES.researchApps && <Route path={FEATURE_ROUTES.research} element={<ResearchPage />} />}
          <Route path={`${AREA_PATH_PREFIX}:slug`} element={<PagePerAddress><AreaPage /></PagePerAddress>} />
          <Route path={`${REGION_PATH_PREFIX}:slug`} element={<PagePerAddress><RegionPage /></PagePerAddress>} />
          <Route path={AGENCY_INDEX_PATH} element={<AgenciesIndexPage />} />
          <Route path="/*" element={<MapOrNotFound />} />
          </Routes>
        </React.Suspense>
      </ColorVisionProvider>
    </BrowserRouter>
  </React.StrictMode>
);
