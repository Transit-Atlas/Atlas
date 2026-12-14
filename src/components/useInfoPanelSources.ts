import { useEffect, useMemo, useRef, useState } from 'react';
import type { Agency } from '../App';
import { useSourceCredits } from './SourceCredits';
import { sourceCreditId, useSourcesFocus } from '../utils/sourcesFocus';
import { agencyMatchesQuery } from '../utils/agencySearch';
import type { View } from './infoPanelTypes';

/** The About panel's Schedule sources state: the credits, Sources' own search, the on-screen chip and the open credit page. */
export function useInfoPanelSources(agencies: Agency[], liveOn: boolean, open: boolean, view: View, setView: (v: View) => void) {
  /** CIV-3119: the agency whose credit page Sources has open. */
  const [creditSlug, setCreditSlug] = useState<string | null>(null);
  // CIV-3142: the agencies credited on screen when Sources opened from the map's "and N other agencies"; null shows all.
  const [onMapSlugs, setOnMapSlugs] = useState<readonly string[] | null>(null);
  // CIV-3143 (Ryan picked "1": "add the same search box the agency list already uses, filtering by agency or city"): Sources' own box.
  const [sourcesQuery, setSourcesQuery] = useState('');

  // Closing the panel clears Sources' search and its on-screen chip.
  useEffect(() => {
    if (!open) { setSourcesQuery(''); setOnMapSlugs(null); }
  }, [open]);

  // CIV-461: a name in the map's credit pill opens Schedule sources at that agency's credit (CIV-3119: its own page).
  const sourcesFocus = useSourcesFocus();
  const credits = useSourceCredits(agencies, liveOn);
  const sourcesAskSeen = useRef(0);
  useEffect(() => {
    if (!sourcesFocus.n || !open || sourcesFocus.n === sourcesAskSeen.current) return;
    sourcesAskSeen.current = sourcesFocus.n;
    const known = sourcesFocus.slug && credits.some(c => c.slug === sourcesFocus.slug);
    setCreditSlug(known ? sourcesFocus.slug : null);
    setOnMapSlugs(!known && sourcesFocus.onMap?.length ? sourcesFocus.onMap : null);
    setView(known ? 'source-credit' : 'sources');
  }, [sourcesFocus, open, credits, setView]);
  const openCredit = credits.find(c => c.slug === creditSlug) ?? null;
  // CIV-3143: Sources' credits by the agency list's own search (name, slug or city), or the credit's own name where it has no agency.
  const shownCredits = useMemo(() => credits.filter(c => {
    if (onMapSlugs && !onMapSlugs.includes(c.slug)) return false;
    const a = agencies.find(x => x.slug === c.slug);
    return a ? agencyMatchesQuery(a, sourcesQuery) : agencyMatchesQuery({ name: [c.label.primary, c.label.secondary].filter(Boolean).join(' '), slug: c.slug }, sourcesQuery);
  }), [credits, agencies, sourcesQuery, onMapSlugs]);
  // Back from a credit page lands on that agency's row, not the top of the list.
  useEffect(() => {
    if (view !== 'sources' || !creditSlug) return;
    const t = window.setTimeout(() => document.getElementById(sourceCreditId(creditSlug))?.scrollIntoView?.({ block: 'center' }), 0);
    return () => window.clearTimeout(t);
  }, [view, creditSlug]);

  return { setCreditSlug, onMapSlugs, setOnMapSlugs, sourcesQuery, setSourcesQuery, openCredit, shownCredits };
}
