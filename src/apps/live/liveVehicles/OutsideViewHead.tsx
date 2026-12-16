import { PANEL_SECTION_HEAD } from '../../../styles';
import { countOf } from '../../../../shared/overflowText';

/** The line over a Live route list when none of its vehicles is on screen: main Live's and Studio's (CIV-6048). */
export function OutsideViewHead({ vehicles }: { vehicles: number }) {
  return (
    <div className={`${PANEL_SECTION_HEAD} border-b border-[var(--border-primary)]`}>
      Outside this view · {countOf(vehicles, 'vehicle')}
    </div>
  );
}
