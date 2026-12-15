import type { CSSProperties, ReactElement, ReactNode } from 'react';
import { PanelBody } from '../../components/ui/Panel';
import StudioPanel from '../../components/ui/WidePanel';
import { useColorMode } from '../../hooks/useColorMode';
import { LIVE_TAB_LABEL } from '../../../shared/noticeCopy';
import { PickVehicleList } from '../live/liveVehicles/PickVehicleList';
import { useStudioSearchOpen } from './StudioSearch';
import type { StudioLiveVehicles } from './useStudioLiveVehicles';

/**
 * What takes the place of a Studio Live page's panel, the same on both pages (with weekly figures, or vehicles only): the
 * search's results while it is open, then main Live's own list of overlapping vehicles under a click (CIV-5994).
 */
export default function StudioLivePanel({ search, live: { buses, cardRef }, frameStyle, children }: { search: ReactElement; live: StudioLiveVehicles; frameStyle: CSSProperties; children: ReactNode }) {
  const searchOpen = useStudioSearchOpen();
  const colorMode = useColorMode();
  if (searchOpen) return search;
  if (buses.pickVehicles.length <= 1) return <>{children}</>;
  return (
    <StudioPanel ref={cardRef} style={frameStyle} aria-label={LIVE_TAB_LABEL}>
      <PanelBody>
        <PickVehicleList pickVehicles={buses.pickVehicles} colorMode={colorMode} modeWordFor={buses.modeWordFor} vehicleNounFor={buses.vehicleNounFor} onPick={buses.openVehicle} />
      </PanelBody>
    </StudioPanel>
  );
}
