import React from 'react';
import { BookOpen, Clock, Plane, Ticket, Timer } from 'lucide-react';
import type { ResearchEntry } from '../data/research';
import { AIRPORT_STORY_DRAFT, FARE_BUYS_DRAFT, FARE_FREE_DRAFT, FREQUENT_MEANS_DRAFT, LATE_STORY_DRAFT, WAIT_BANDS_DRAFT } from '../../shared/researchStories';

/**
 * A research story still being built: main.tsx registers its route and the /research index shows its card with a "Draft" tag,
 * both on the dev server only (CIV-1550). A new draft is added here once; when it is published it moves to RESEARCH.
 */
export interface ResearchDraft extends Pick<ResearchEntry, 'href' | 'Icon' | 'kind' | 'title'> {
  Component: React.ComponentType;
}

// The whole list sits behind import.meta.env.DEV, so a built bundle has no draft route, card or page chunk at all.
export const RESEARCH_DRAFTS: readonly ResearchDraft[] = import.meta.env.DEV
  ? [
      {
        href: AIRPORT_STORY_DRAFT.path,
        Icon: Plane,
        kind: 'Story',
        title: AIRPORT_STORY_DRAFT.cardTitle,
        Component: React.lazy(() => import('./AirportStory')),
      },
      // CIV-4897: Strategy's shortlist, built for Ryan to pick from.
      { href: LATE_STORY_DRAFT.path, Icon: Timer, kind: 'Data', title: LATE_STORY_DRAFT.cardTitle, Component: React.lazy(() => import('./LatePolicyPage')) },
      { href: WAIT_BANDS_DRAFT.path, Icon: Clock, kind: 'Data', title: WAIT_BANDS_DRAFT.cardTitle, Component: React.lazy(() => import('./WaitBandsPage')) },
      { href: FREQUENT_MEANS_DRAFT.path, Icon: BookOpen, kind: 'Data', title: FREQUENT_MEANS_DRAFT.cardTitle, Component: React.lazy(() => import('./FrequentMeansPage')) },
      // CIV-4900 (Ryan picked 1): the two fare pages, as data and index pages.
      { href: FARE_BUYS_DRAFT.path, Icon: Ticket, kind: 'Data', title: FARE_BUYS_DRAFT.cardTitle, Component: React.lazy(() => import('./FareBuysPage')) },
      { href: FARE_FREE_DRAFT.path, Icon: Ticket, kind: 'Data', title: FARE_FREE_DRAFT.cardTitle, Component: React.lazy(() => import('./FareFreePage')) },
    ]
  : [];
