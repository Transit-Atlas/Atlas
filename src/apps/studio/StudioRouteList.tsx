import { useMemo, type CSSProperties, type Ref } from 'react';
import { DisambiguationPanel } from '../../components/Interval/panels/DisambiguationPanel';
import { useColorMode } from '../../hooks/useColorMode';
import { chooserRouteRows } from '../../utils/chooserRoutes';
import { SIDEBAR_CARD, SIDEBAR_PANEL_WIDTH } from '../../styles';
import type { Agency } from '../../App';
import type { DayType, TimePeriod } from '../../hooks/useIntervalStats';

/**
 * CIV-6392 (CIV-6048; Ryan: "i literally asked for these both to be brought up to parity"): a click where several routes' lines meet on
 * Studio's Live lists those routes, in the main map's own route list, as Live does; Studio did nothing.
 */
export function StudioRouteList({ ref, keys, layers, agencies, day, period, onPick, onClose, frameStyle }: {
  ref?: Ref<HTMLDivElement>;
  /** The routes under the click, by the map's own keys. */
  keys: readonly string[];
  layers: Record<string, GeoJSON.FeatureCollection>;
  agencies: Agency[];
  day: DayType;
  period: TimePeriod;
  onPick: (key: string) => void;
  onClose: () => void;
  frameStyle: CSSProperties;
}) {
  const colorMode = useColorMode();
  const rows = useMemo(() => chooserRouteRows(keys, layers, agencies, colorMode, day, period), [keys, layers, agencies, colorMode, day, period]);
  return (
    <div ref={ref} className={`${SIDEBAR_CARD} ${SIDEBAR_PANEL_WIDTH}`} style={frameStyle}>
      <DisambiguationPanel disambigDetails={rows} setSelectedRoute={key => { if (key) onPick(key); }} setDisambiguationRoutes={onClose} />
    </div>
  );
}
