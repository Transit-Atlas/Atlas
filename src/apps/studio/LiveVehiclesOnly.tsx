import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { RouteTitleName } from '../../components/RouteRowName';
import RouteListRow from '../../components/RouteListRow';
import { PanelBody } from '../../components/ui/Panel';
import StudioPanel from '../../components/ui/WidePanel';
import { PanelSectionsProvider } from '../live/components/panelSections';
import { CardHelpNotice, SidebarCardHeader, SidebarCardHeaderBlock, SidebarCardShell } from '../../components/Interval/cardUi';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { ViewLoadingPill } from '../../components/ViewLoadingPanel';
import { LIVE_NOTHING_ACTIVE, LIVE_NOTHING_ACTIVE_HINT } from '../../../shared/noticeCopy';
import { usePageMapOverlay } from '../../context/PageMapOverlay';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';
import { liveFollowsHere } from '../../lib/liveFollowsHere';
import { useStudioMapFrame } from '../../context/StudioMapFrame';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { routeLinesForFit } from '../../utils/routeFitTarget';
import { useAgencies } from '../../hooks/useAgencies';
import { liveAgencyDayHour } from '../../../shared/liveScheduledHeadway';
import { AgencyPageHeader } from '../../components/Interval/agencyCard/AgencyCardHeader';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildRouteFacts, type RouteLabel } from '../../../shared/routeFacts';
import { compareRouteNumber } from '../../../shared/sortCompare';
import { StudioLiveSearch } from './StudioSearch';
import StudioChips, { type StudioMenu } from './StudioChips';
import RouteRightNow from './RouteRightNow';
import StudioLivePanel from './StudioLivePanel';
import { useStudioRunning } from './StudioRunningRoutes';
import { OutsideViewHead } from '../live/liveVehicles/OutsideViewHead';

/**
 * CIV-3188 (b), CIV-3173 (Ryan picked 1: "Until each has a week of data, Studio lists all 5 with live buses only"): Studio
 * Live for a city the Live map shows vehicles for that has no weekly figures yet, with the Live map's vehicle dots on the map.
 * No week figures, so no Time chip, no Views and no segments on the map.
 *
 * CIV-3188 (Ryan, 2026-11-29: "Shouldn't it be showing the destinations and ranges too?", "We don't have a panel that shows
 * only this info is my point"): no panel of its own. The city's panel lists each route running now with the Live route
 * card's own rows (RouteRightNow: each destination with its live vehicles and live ranges), and a route's panel is that
 * same card. Guarded by liveVehiclesOnlyPanel.test.tsx.
 */

export default function LiveVehiclesOnly({ slug, route, setRoute, agencyMenu, headerPortal, frameStyle, frameTo, live }: {
  slug: string;
  /** The agency's current vehicles, drawn on the map by Live (useStudioLiveVehicles, CIV-5723). */
  live: StudioLiveVehicles;
  route: string | null;
  setRoute: (r: string | null) => void;
  agencyMenu: StudioMenu | null;
  headerPortal: Element | null;
  frameStyle: CSSProperties;
  /** The city's corners (longitude, latitude), so the map moves to it as the no-data note does (no lines drawn). */
  frameTo?: readonly [number, number][] | null;
}) {
  const agencyName = useLiveAgencyName(slug);
  // The shared agency card's top, as on Live and Fleet; this panel's routes start below it.
  const { agencies } = useAgencies();
  const agencyEntry = agencies.find(a => a.slug === slug) ?? null;
  const geo = useAgencyGeo(slug);
  const { buses, cardRef, closeLists } = live;
  // Only the routes Live follows here (YRT: Viva Blue), so the search never opens a route Live has no vehicles for.
  const routes = useMemo(() => {
    const seen = new Map<string, { route: string; longName: string | null; routeType: number | null; label: RouteLabel }>();
    for (const f of geo?.features ?? []) {
      const p = f.properties as ShapeProperties | null;
      if (p?.routeShortName && !seen.has(p.routeShortName) && liveFollowsHere(slug, p.routeShortName)) seen.set(p.routeShortName, { route: p.routeShortName, longName: p.routeLongName ?? null, routeType: p.routeType ?? null, label: buildRouteFacts(p, slug).label });
    }
    return [...seen.values()];
  }, [geo, slug]);
  const routeRow = route ? routes.find(r => r.route === route) ?? null : null;
  // The route's one label, from route facts (CIV-984), as every route list and card shows it.
  const label = routeRow?.label ?? null;

  const { setOverlay } = usePageMapOverlay();
  const { frameKey, framedMemory } = useStudioMapFrame();
  // CIV-6108: the opened route's shapes here, for the shared on-screen check in PageMapLayer.
  const openRouteLines = useMemo(() => route ? { key: `${slug}:${route}`, lines: geo ? routeLinesForFit(geo.features, p => p.routeShortName === route) : [] } : null, [geo, route, slug]);
  const vehicleCardOpen = buses.card != null;
  useEffect(() => {
    setOverlay({ layer: { kind: 'lines', lines: [], frameTo: frameTo ?? undefined }, lineColours: 'frequency', selected: null, onPick: () => {}, closeOpen: closeLists, frameKey, framedMemory, frameCard: cardRef, openRouteLines, vehicleCardOpen });
  }, [setOverlay, frameTo, frameKey, framedMemory, cardRef, closeLists, openRouteLines, vehicleCardOpen]);
  useEffect(() => () => setOverlay(null), [setOverlay]);
  // The live vehicles on the map, drawn by the map's own Live vehicle layer (the Live map's dots); an open route stays at
  // full strength and the others fade, as on the Live map.
  const { vehicles, answered, feedError } = live;
  // The routes running on screen now, in route order, each drawn with the Live route card's own rows: the same routes main Live
  // and Studio's other cities list (Ryan on CIV-3049, "The list always matches the map"; CIV-6304).
  const { names, offScreenOnly } = useStudioRunning(slug, vehicles);
  // CIV-6087: the mode pill picked in the card's top keeps the list to that mode's routes.
  const [modeRoutes, setModeRoutes] = useState<ReadonlySet<string> | null>(null);
  // CIV-6094 through the shared pills: they count the routes running now and grey a mode with none, as Live's full card does; the
  // routes the feed sends say why (no vehicle out, or no live data for that mode at all).
  const sent = useMemo(() => new Set(vehicles.map(v => v.routeShortName)), [vehicles]);
  const pillsLive = useMemo(() => ({ listed: names, sent }), [names, sent]);
  // The search lists only those routes too, so a row it finds always opens (CIV-6048).
  const searchLive = useMemo(() => { const own = new Set(routes.map(r => r.route)); return { ...live, vehicles: vehicles.filter(v => own.has(v.routeShortName)) }; }, [live, vehicles, routes]);
  const running = useMemo(() => routes.filter(r => names.has(r.route) && (!modeRoutes || modeRoutes.has(r.route))).sort((a, b) => compareRouteNumber(a.route, b.route, a.longName, b.longName)), [routes, names, modeRoutes]);

  return (
    <>
      <StudioChips container={headerPortal} menus={[agencyMenu]} />
      <StudioLivePanel live={live} frameStyle={frameStyle} search={<StudioLiveSearch live={searchLive} agencySlug={slug} onPick={setRoute} frameStyle={frameStyle} />}>
      {route && label ? (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={label.text}>
          <PanelBody className="px-4 pt-4 pb-2">
            {/* CIV-5297: THE Live route card, as main Live draws it; this panel's header only while it can't be built. */}
            <SidebarCardShell>
              <PanelSectionsProvider>
                <RouteRightNow buses={buses} slug={slug} routeShortName={route} card={{
                  back: { to: agencyName, onClick: () => setRoute(null) },
                  header: <SidebarCardHeaderBlock><SidebarCardHeader back={{ to: agencyName, onClick: () => setRoute(null) }} title={<RouteTitleName label={label} />} /></SidebarCardHeaderBlock>,
                }} />
              </PanelSectionsProvider>
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      ) : !answered ? (
        <ViewLoadingPill what={agencyName} />
      ) : !vehicles.length ? (
        // A feed that isn't answering, or no vehicle running: the Live map's own lines (LiveVehicles), never an empty panel.
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName}>
          <PanelEmpty kind={feedError ? 'error' : 'empty'} detail={feedError ? undefined : <CardHelpNotice message={LIVE_NOTHING_ACTIVE_HINT} />}>{feedError ?? LIVE_NOTHING_ACTIVE}</PanelEmpty>
        </StudioPanel>
      ) : (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName} data-report-anchor="true">
          {agencyEntry && <AgencyPageHeader agency={agencyEntry} day={liveAgencyDayHour(slug).day} period="all" live={pillsLive} onModeRoutes={setModeRoutes} />}
          <PanelBody className="px-4 pt-4 pb-2">
            <SidebarCardShell>
              {offScreenOnly && <OutsideViewHead vehicles={vehicles.length} />}
              {running.map(r => (
                <section key={r.route} aria-label={r.label.text} className="mb-4">
                  {/* The route's row as the Live map's route list draws it; opens the route's own panel. */}
                  <RouteListRow shortName={r.label.primary} name={r.label.secondary} onClick={() => setRoute(r.route)} variant="spaced" />
                  <MountWhenSeen>
                    <PanelSectionsProvider>
                      <RouteRightNow buses={buses} slug={slug} routeShortName={r.route} />
                    </PanelSectionsProvider>
                  </MountWhenSeen>
                </section>
              ))}
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      )}
      </StudioLivePanel>
    </>
  );
}

/**
 * A city like Halifax runs dozens of routes at once, and each route's rows read their own live figures, so a route's rows
 * mount only once its section scrolls into the panel (then stay).
 */
function MountWhenSeen({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement | null>(null);
  const [seen, setSeen] = useState(() => typeof IntersectionObserver === 'undefined');
  useEffect(() => {
    if (seen || !ref.current) return;
    const io = new IntersectionObserver(entries => { if (entries.some(e => e.isIntersecting)) setSeen(true); }, { rootMargin: '200px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [seen]);
  return <div ref={ref} className={seen ? undefined : 'min-h-16'}>{seen ? children : null}</div>;
}
