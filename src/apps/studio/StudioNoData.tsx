import { useEffect, type CSSProperties } from 'react';
import { usePageMapOverlay } from '../../context/PageMapOverlay';
import { useStudioMapFrame } from '../../context/StudioMapFrame';
import { PanelBody } from '../../components/ui/Panel';
import StudioPanel from '../../components/ui/WidePanel';
import PanelEmpty from '../../components/ui/PanelEmpty';
import { AgencyList, AgencyListRow } from '../../components/ui/AgencyList';
import { PANEL_SECTION_HEAD } from '../../styles';
import { studioNoPageDataText, studioPageHasText } from '../../../shared/studioWording';
import StudioChips, { type StudioMenu } from './StudioChips';
import LiveCityList from '../live/components/LiveCityList';
import type { Agency } from '../../App';

/**
 * CIV-1883: the page has no data for the agency Studio is on. The agency stays chosen (Ryan: "The city should be
 * persistent"); the panel says so plainly and lists the agencies this page does have, each one a way to switch.
 * CIV-2054 (Ryan: "This design is not used anywhere else in the app"): the list is the app's agency list rows, under
 * "Live has:", with each agency's full name and place from the shared name source.
 * CIV-3188 (Ryan: "Why does it say 'Live has' if the other screens dont have text like that"): on Live, the list is the
 * map's own Live city list (LiveCityList), imported, with no heading, so it reads exactly as the map's does.
 */
export default function StudioNoData({ pageName, agencyName, rows, onPick, agencyMenu, headerPortal, frameStyle, frameTo, liveCities }: {
  pageName: string;
  /** The chosen agency's full name. */
  agencyName: string;
  rows: ReadonlyArray<{ slug: string; primary: string; secondary?: string }>;
  onPick: (slug: string) => void;
  agencyMenu: StudioMenu | null;
  headerPortal: Element | null;
  frameStyle: CSSProperties;
  /** CIV-2054: the city's corners (longitude, latitude), so the map moves to it though the note draws nothing. */
  frameTo?: readonly [number, number][] | null;
  /** On Live: the catalog, so the note lists the map's Live cities through LiveCityList instead of `rows`. */
  liveCities?: Agency[];
}) {
  const line = studioNoPageDataText(pageName, agencyName);
  // The map goes to the city as on every other page, through the page overlay's own framing (frameKey per agency).
  const { setOverlay } = usePageMapOverlay();
  const { frameKey, framedMemory } = useStudioMapFrame();
  useEffect(() => {
    if (!frameTo?.length) return;
    setOverlay({ layer: { kind: 'lines', lines: [], frameTo }, lineColours: null, selected: null, onPick: () => {}, frameKey, framedMemory });
  }, [setOverlay, frameTo, frameKey, framedMemory]);
  useEffect(() => () => setOverlay(null), [setOverlay]);
  return (
    <>
      <StudioChips container={headerPortal} menus={[agencyMenu]} />
      <StudioPanel style={frameStyle} aria-label={line}>
        <PanelBody>
          <PanelEmpty>{line}</PanelEmpty>
          {liveCities ? <LiveCityList agencies={liveCities} onPick={onPick} /> : rows.length > 0 && (
            <>
              <div className={PANEL_SECTION_HEAD}>{studioPageHasText(pageName)}</div>
              <AgencyList>
                {rows.map(r => <AgencyListRow key={r.slug} primary={r.primary} secondary={r.secondary} onClick={() => onPick(r.slug)} />)}
              </AgencyList>
            </>
          )}
        </PanelBody>
      </StudioPanel>
    </>
  );
}
