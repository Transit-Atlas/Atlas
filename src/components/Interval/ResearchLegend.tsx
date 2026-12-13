import { getNightServiceTierColor, getTierColor } from '../../../shared/colors';
import { useColorMode } from '../../hooks/useColorMode';
import { headwayBandLabel, headwayTierLabel } from '../../utils/headwayText';
import { MAP_BADGE, MAP_PILL_HEIGHT, MAP_BADGE_LABEL } from '../../styles';
import MapKey from '../ui/MapKey';
import { FREQUENT_GRADES, type FrequentServiceFrequency } from '../../../shared/frequentService';
import { DEFAULT_NIGHT_GRADE, NIGHT_GRADES, type NightServiceFrequency } from '../../../shared/nightService';
import { MAP_COLOURS_LABEL } from '../../../shared/noticeCopy';

/**
 * The colour key for a research mode, drawn as a stat-pill beside the route and agency pills
 * (the one placement rule for every view's legend). Night has one colour; Frequent Service has one
 * for 15 min and, in its 30 min view, a second for the 16 to 30 min routes.
 */
export default function ResearchLegend({ view, frequentFrequency, nightFrequency = DEFAULT_NIGHT_GRADE }: { view: 'night' | 'frequent'; frequentFrequency: FrequentServiceFrequency; nightFrequency?: NightServiceFrequency }) {
  const mode = useColorMode();
  return (
    <div className={`${MAP_BADGE} ${MAP_PILL_HEIGHT}`} role="group" aria-label={MAP_COLOURS_LABEL}>
      <MapKey steps={view === 'night'
        // CIV-1329: one shade per night grade up to the one selected (30 darker, 90 lighter).
        ? NIGHT_GRADES.filter(grade => grade <= nightFrequency)
          .map(grade => ({ color: getNightServiceTierColor(grade, mode), label: <span className={MAP_BADGE_LABEL}>{headwayTierLabel(grade)}</span> }))
        : [
          { color: getTierColor('15', mode), label: <span className={MAP_BADGE_LABEL}>{headwayTierLabel(FREQUENT_GRADES[0])}</span> },
          ...(frequentFrequency === FREQUENT_GRADES[1] ? [{ color: getTierColor('30', mode), label: <span className={MAP_BADGE_LABEL}>{headwayBandLabel(FREQUENT_GRADES[0] + 1, FREQUENT_GRADES[1])}</span> }] : []),
        ]} />
    </div>
  );
}
