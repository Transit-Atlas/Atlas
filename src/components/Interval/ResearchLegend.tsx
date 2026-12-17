import { getNightServiceTierColor, getTierColor } from '../../../shared/colors';
import { useColorMode } from '../../hooks/useColorMode';
import { headwayBandNumber, headwayTierNumber } from '../../../shared/headwayText';
import { MapKeyPill } from '../ui/MapKeyPill';
import { FREQUENT_GRADES, type FrequentServiceFrequency } from '../../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE, NIGHT_GRADES, type NightServiceFrequency } from '../../../shared/nightService';
import { MAP_COLOURS_LABEL, MAP_KEY_FREQUENCY, MAP_KEY_FREQUENCY_UNIT } from '../../../shared/noticeCopy';

/**
 * The colour key for a research mode, the map's one key pill (MapKeyPill, CIV-4910) beside the route and agency pills
 * (the one placement rule for every view's legend). Night has one colour; Frequent Service has one
 * for 15 min and, in its 30 min view, a second for the 16 to 30 min routes.
 */
export default function ResearchLegend({ view, frequentFrequency, nightFrequency = DEFAULT_NIGHT_GRADE }: { view: 'night' | 'frequent'; frequentFrequency: FrequentServiceFrequency; nightFrequency?: NightServiceFrequency }) {
  const mode = useColorMode();
  const steps = view === 'night'
    // CIV-1329: one shade per night grade up to the one selected (30 darker, 90 lighter).
    ? NIGHT_GRADES.filter(grade => grade <= nightFrequency).map(grade => ({ color: getNightServiceTierColor(grade, mode), label: headwayTierNumber(grade) }))
    : [
      { color: getTierColor('15', mode), label: headwayTierNumber(FREQUENT_GRADES[0]) },
      ...(frequentFrequency === FREQUENT_GRADES[1] ? [{ color: getTierColor('30', mode), label: headwayBandNumber(FREQUENT_GRADES[0] + 1, FREQUENT_GRADES[1]) }] : []),
    ];
  return <MapKeyPill label={MAP_COLOURS_LABEL} heading={MAP_KEY_FREQUENCY} unit={MAP_KEY_FREQUENCY_UNIT} steps={steps} />;
}
