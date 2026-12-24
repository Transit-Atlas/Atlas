import type React from 'react';
import type { ResearchEntry } from '../data/research';
import type { DayType } from '../../shared/dayTypes';
import type { NearbyChoice } from '../../shared/connections';
import type { NightServiceFrequency } from '../../shared/nightService';
import type { BustangData } from '../utils/bustangConnections';
import type { StoryStage } from '../../shared/researchStories';
import { EDITORIAL_DRAFTS_MISSING, RESEARCH_EDITORIAL_DRAFTS } from 'virtual:research-drafts';

/**
 * A research story still being built (CIV-1550): main.tsx registers its route and the /research index shows its card with a
 * "Draft" tag, on the dev server only. CIV-5082: drafts live only in the private Atlas-Editorial repo (site/stories/<slug>/,
 * whose index.ts default-exports one of these); scripts/editorialDrafts.ts loads them from a local checkout on the dev
 * server, and a build gets none. Publishing a story moves its folder into Atlas.
 */
export interface EditorialDraft extends Pick<ResearchEntry, 'href' | 'Icon' | 'kind' | 'title'> {
  /** Where it sits among the drafts. */
  order: number;
  /** Its page; a map view (`mapView`) has none: App draws its panel over the map at its address. */
  Component?: React.ComponentType;
  /** A view of the main map (CIV-5082): Overnight or Bustang connections, whose panel is App's `mapView` slot. */
  mapView?: DraftMapView;
  /** Its study line and the date of its figures (YYYY-MM-DD). CIV-5749: the line is its card's text on /research. */
  index?: { line: string; date: string };
  /**
   * CIV-5749 (Ryan: "why does opening airports here open github like when i click it instead of the actual story"): the title
   * of its entry in Atlas-Editorial research/INDEX.md's public section, without the "(story)" note, so /internal/research
   * opens the story here rather than its write-up on GitHub (storyLinks, shared/internalResearch.ts).
   */
  research?: string;
  /** CIV-5769: where the story stands, from the one list (STORY_STAGES, shared/researchStories.ts). A draft is never Published. */
  stage: Exclude<StoryStage, 'Published'>;
}

export const RESEARCH_DRAFTS: readonly EditorialDraft[] = import.meta.env.DEV ? RESEARCH_EDITORIAL_DRAFTS : [];

/** On the dev server with no Atlas-Editorial checkout: the /research index says the drafts aren't loaded. */
export const DRAFTS_NOT_LOADED: boolean = import.meta.env.DEV === true && EDITORIAL_DRAFTS_MISSING;

/** The Overnight panel's props: what App hands the Night map view (CIV-929, CIV-998). */
export interface NightPanelProps {
  active?: boolean;
  layers: Record<string, GeoJSON.FeatureCollection>;
  query?: string;
  frequency: NightServiceFrequency;
  onRouteSelect?: (agencySlug: string, routeId: string) => void;
  /** The info card's back link: leaves Night for the main map at the same spot (CIV-929). */
  onBackToMap: () => void;
  /** A route is selected: its card takes this panel's place, as in Live. */
  selectionActive?: boolean;
  /** The agency registry, for each agency's short name and place (CIV-998). */
  agencyCatalog?: ReadonlyArray<{ slug: string; name: string; cities?: string[]; displayArea?: string; nameQualifier?: string; parentAgency?: string }>;
}

/** The Bustang connections panel's props (CIV-101). */
export interface BustangPanelProps {
  active: boolean;
  data: BustangData | null;
  day: DayType;
  setDay: (day: DayType) => void;
  within: NearbyChoice;
  setWithin: (within: NearbyChoice) => void;
  onRouteSelect: (agencySlug: string, routeId: string) => void;
  onBackToMap: () => void;
  selectionActive?: boolean;
}

/** Each map view's panel props. */
type PanelProps = { night: NightPanelProps; bustang: BustangPanelProps };

export type DraftMapView =
  | { app: 'night'; Panel: React.ComponentType<NightPanelProps> }
  | { app: 'bustang'; Panel: React.ComponentType<BustangPanelProps> };

/** The map view's panel from its draft, or null with no checkout (or on a build): App then shows the plain map. */
export function draftMapPanel<A extends DraftMapView['app']>(app: A, drafts: readonly EditorialDraft[] = RESEARCH_DRAFTS): React.ComponentType<PanelProps[A]> | null {
  // The draft's mapView pairs each app with its own panel, so the one found for `app` takes that app's props.
  return (drafts.find(d => d.mapView?.app === app)?.mapView?.Panel ?? null) as unknown as React.ComponentType<PanelProps[A]> | null;
}

/** The map views a loaded draft draws (none on a build or with no checkout): appGate sends the others to the plain map. */
export const DRAFT_MAP_VIEWS: ReadonlySet<DraftMapView['app']> = new Set(RESEARCH_DRAFTS.flatMap(d => (d.mapView ? [d.mapView.app] : [])));
