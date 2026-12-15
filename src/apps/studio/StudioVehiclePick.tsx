import { forwardRef, type CSSProperties } from 'react';
import { PanelBody } from '../../components/ui/Panel';
import StudioPanel from '../../components/ui/WidePanel';
import { useColorMode } from '../../hooks/useColorMode';
import { LIVE_TAB_LABEL } from '../../../shared/noticeCopy';
import { PickVehicleList } from '../live/liveVehicles/PickVehicleList';
import type { StudioBuses } from './useStudioLiveVehicles';

/** CIV-5994: overlapping vehicles under a click on Studio's map, main Live's own list to pick one from. */
const StudioVehiclePick = forwardRef<HTMLDivElement, { buses: StudioBuses; frameStyle: CSSProperties }>(function StudioVehiclePick({ buses, frameStyle }, ref) {
  const colorMode = useColorMode();
  return (
    <StudioPanel ref={ref} style={frameStyle} aria-label={LIVE_TAB_LABEL}>
      <PanelBody>
        <PickVehicleList pickVehicles={buses.pickVehicles} colorMode={colorMode} modeWordFor={buses.modeWordFor} vehicleNounFor={buses.vehicleNounFor} onPick={buses.openVehicle} />
      </PanelBody>
    </StudioPanel>
  );
});
export default StudioVehiclePick;
