import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { PanelBody } from '../../components/ui/Panel';
import StudioPanel from '../../components/ui/WidePanel';
import { useColorMode } from '../../hooks/useColorMode';
import { LIVE_TAB_LABEL } from '../../../shared/noticeCopy';
import { SIDEBAR_CARD_ABOVE_KEY } from '../../mapOverlayLayout';
import { SIDEBAR_CARD, SIDEBAR_CARD_MAX_H, SIDEBAR_PANEL_WIDTH } from '../../styles';
import { LiveStatusPanel } from '../live/components/LiveStatusPill';
import { PickVehicleList } from '../live/liveVehicles/PickVehicleList';
import { useStudioSearchOpen } from './StudioSearch';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';

// No width on the panel here: it keeps its own. A percentage one animated back through the map's full width as the list closed,
// so for a moment the panel covered the map and took the click meant for a vehicle (CIV-6002).
const STATUS_COLUMN = `${SIDEBAR_CARD} ${SIDEBAR_PANEL_WIDTH} ${SIDEBAR_CARD_MAX_H} ${SIDEBAR_CARD_ABOVE_KEY} flex flex-col gap-3 *:!relative *:!inset-auto *:last:min-h-0`;

/**
 * What takes the place of a Studio Live page's panel, the same on both pages (with weekly figures, or vehicles only): the
 * search's results while it is open, then main Live's own list of overlapping vehicles under a click (CIV-5994).
 */
export default function StudioLivePanel({ search, live: { buses, cardRef, status: { liveStatusFeeds, liveListOpen, liveListRef } }, frameStyle, children }: { search: ReactElement; live: StudioLiveVehicles; frameStyle: CSSProperties; children: ReactNode }) {
  const searchOpen = useStudioSearchOpen();
  const colorMode = useColorMode();
  const panel = searchOpen ? search : buses.pickVehicles.length <= 1 ? children : (
    <StudioPanel ref={cardRef} style={frameStyle} aria-label={LIVE_TAB_LABEL}>
      <PanelBody>
        <PickVehicleList pickVehicles={buses.pickVehicles} colorMode={colorMode} modeWordFor={buses.modeWordFor} vehicleNounFor={buses.vehicleNounFor} onPick={buses.openVehicle} />
      </PanelBody>
    </StudioPanel>
  );
  // CIV-5999: the list the Live button opens, above the panel as in main Live's card column. One element open or closed, so
  // opening the list never remounts the panel; while it is open the panel takes its place in the column, not its own.
  return (
    <div className={liveListOpen ? STATUS_COLUMN : 'contents'} style={liveListOpen ? frameStyle : undefined}>
      {liveListOpen && liveStatusFeeds && <LiveStatusPanel ref={liveListRef} feeds={liveStatusFeeds} />}
      {panel}
    </div>
  );
}
