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
import { useLiveVehiclesMapOverlay, type LiveVehicle } from '../../context/LiveVehiclesMapOverlay';
import { useLiveFeeds } from '../../hooks/useLiveFeeds';
import { liveFollowsRoute } from '../../../shared/livePollingConfig';
import { useStudioMapFrame } from '../../context/StudioMapFrame';
import { useAgencyGeo } from '../../hooks/useAgencyGeo';
import { useLiveAgencyName } from '../../hooks/useLiveAgencyName';
import type { ShapeProperties } from '../../hooks/useIntervalStats';
import { buildRouteFacts, type RouteLabel } from '../../../shared/routeFacts';
import { compareRouteNumber } from '../../../shared/sortCompare';
import { StudioRouteSearch, useStudioSearchOpen } from './StudioSearch';
import StudioChips, { type StudioMenu } from './StudioChips';
import RouteRightNow from './RouteRightNow';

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
const NO_VEHICLES: LiveVehicle[] = [];

export default function LiveVehiclesOnly({ slug, route, setRoute, agencyMenu, headerPortal, frameStyle, frameTo }: {
  slug: string;
  route: string | null;
  setRoute: (r: string | null) => void;
  agencyMenu: StudioMenu | null;
  headerPortal: Element | null;
  frameStyle: CSSProperties;
  /** The city's corners (longitude, latitude), so the map moves to it as the no-data note does (no lines drawn). */
  frameTo?: readonly [number, number][] | null;
}) {
  const agencyName = useLiveAgencyName(slug);
  const geo = useAgencyGeo(slug);
  const cardRef = useRef<HTMLDivElement | null>(null);
  // Only the routes Live follows here (YRT: Viva Blue), so the search never opens a route Live has no vehicles for.
  const routes = useMemo(() => {
    const seen = new Map<string, { route: string; longName: string | null; routeType: number | null; label: RouteLabel }>();
    for (const f of geo?.features ?? []) {
      const p = f.properties as ShapeProperties | null;
      if (p?.routeShortName && !seen.has(p.routeShortName) && liveFollowsRoute(slug, p.routeShortName)) seen.set(p.routeShortName, { route: p.routeShortName, longName: p.routeLongName ?? null, routeType: p.routeType ?? null, label: buildRouteFacts(p, slug).label });
    }
    return [...seen.values()];
  }, [geo, slug]);
  const routeRow = route ? routes.find(r => r.route === route) ?? null : null;
  // The route's one label, from route facts (CIV-984), as every route list and card shows it.
  const label = routeRow?.label ?? null;

  const { setOverlay } = usePageMapOverlay();
  const { frameKey, framedMemory } = useStudioMapFrame();
  useEffect(() => {
    setOverlay({ layer: { kind: 'lines', lines: [], frameTo: frameTo ?? undefined }, selected: null, onPick: () => {}, frameKey, framedMemory, frameCard: cardRef });
  }, [setOverlay, frameTo, frameKey, framedMemory]);
  useEffect(() => () => setOverlay(null), [setOverlay]);
  // The live vehicles on the map, drawn by the map's own Live vehicle layer (the Live map's dots); an open route stays at
  // full strength and the others fade, as on the Live map.
  const { vehiclesBySlug, errorBySlug } = useLiveFeeds(true, [slug], slug);
  const feedError = errorBySlug[slug] ?? null;
  const vehicles = vehiclesBySlug[slug] ?? NO_VEHICLES;
  // The routes running now, in route order, each drawn with the Live route card's own rows.
  const running = useMemo(() => {
    const live = new Set(vehicles.map(v => v.routeShortName));
    return routes.filter(r => live.has(r.route)).sort((a, b) => compareRouteNumber(a.route, b.route, a.longName, b.longName));
  }, [routes, vehicles]);
  const { setOverlay: setVehicleOverlay } = useLiveVehiclesMapOverlay();
  useEffect(() => {
    setVehicleOverlay({ vehicles, focus: route ? { agencySlug: slug, routeShortName: route } : null });
  }, [setVehicleOverlay, vehicles, slug, route]);
  useEffect(() => () => setVehicleOverlay(null), [setVehicleOverlay]);

  const searchOpen = useStudioSearchOpen();
  return (
    <>
      <StudioChips container={headerPortal} menus={[agencyMenu]} />
      {searchOpen ? (
        <StudioRouteSearch agencySlug={slug} agencyName={agencyName} routes={routes} onPick={setRoute} frameStyle={frameStyle} />
      ) : route && label ? (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={label.text}>
          <PanelBody className="px-4 pt-4 pb-2">
            {/* CIV-5297: THE Live route card, as main Live draws it; this panel's header only while it can't be built. */}
            <SidebarCardShell>
              <PanelSectionsProvider>
                <RouteRightNow slug={slug} routeShortName={route} card={{
                  back: { to: agencyName, onClick: () => setRoute(null) },
                  header: <SidebarCardHeaderBlock><SidebarCardHeader back={{ to: agencyName, onClick: () => setRoute(null) }} title={<RouteTitleName label={label} />} /></SidebarCardHeaderBlock>,
                }} />
              </PanelSectionsProvider>
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      ) : !vehiclesBySlug[slug] && !feedError ? (
        <ViewLoadingPill what={agencyName} />
      ) : !vehicles.length ? (
        // A feed that isn't answering, or no vehicle running: the Live map's own lines (LiveVehicles), never an empty panel.
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName}>
          <PanelEmpty kind={feedError ? 'error' : 'empty'} detail={feedError ? undefined : <CardHelpNotice message={LIVE_NOTHING_ACTIVE_HINT} />}>{feedError ?? LIVE_NOTHING_ACTIVE}</PanelEmpty>
        </StudioPanel>
      ) : (
        <StudioPanel ref={cardRef} style={frameStyle} aria-label={agencyName}>
          <PanelBody className="px-4 pt-4 pb-2">
            <SidebarCardShell>
              {running.map(r => (
                <section key={r.route} aria-label={r.label.text} className="mb-4">
                  {/* The route's row as the Live map's route list draws it; opens the route's own panel. */}
                  <RouteListRow shortName={r.label.primary} name={r.label.secondary} onClick={() => setRoute(r.route)} variant="spaced" />
                  <MountWhenSeen>
                    <PanelSectionsProvider>
                      <RouteRightNow slug={slug} routeShortName={r.route} />
                    </PanelSectionsProvider>
                  </MountWhenSeen>
                </section>
              ))}
            </SidebarCardShell>
          </PanelBody>
        </StudioPanel>
      )}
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
