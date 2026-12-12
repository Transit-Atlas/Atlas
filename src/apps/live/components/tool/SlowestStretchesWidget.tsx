import Widget from './Widget';
import { STUDIO_LIVE_PENDING as W } from '../../../../../shared/liveWording';
import { stretchLabel } from '../../../../../shared/stopLabel';
import { nameCase } from '../../../../../shared/format';
import type { SlowStretch } from '../../../../../shared/liveSpeedRank';
import { STUCK_VIEW_SHOWN } from '../../../../../shared/rules/live';

/**
 * CIV-4074 (CIV-4070 M3; Ryan: "where does route X get stuck at PM peak?"): a route's slowest stretches for the time of day,
 * slowest first, from the same ranking as the MCP's route_speed (shared/liveSpeedRank.ts rankRouteStretches). Each row is a
 * button that opens the stretch on the map; its lines are its average speed and, where the file has it and STUCK_VIEW_SHOWN is on, its stuck time.
 * Words pending Ryan's OK (STUDIO_LIVE_PENDING).
 */
export default function SlowestStretchesWidget({ rows, onPick, demoMinWeekdays }: {
  rows: readonly SlowStretch[];
  onPick: (s: SlowStretch) => void;
  /** CIV-4488: the Speed file's demo weekdays minimum (Spokane, Mac only); each row then says how many weekdays it rests on. */
  demoMinWeekdays?: number;
}) {
  return (
    <Widget title={W.slowestTitle} size="medium">
      <ul className="m-0 p-0">
        {rows.map(s => (
          <li key={`${s.directionId}:${s.fromStopId}>${s.toStopId}`} className="list-none">
            <button type="button" onClick={() => onPick(s)} className="w-full rounded-lg px-1.5 py-1.5 text-left text-sm hover:bg-[var(--bg-hover)] max-sm:min-h-[44px]">
              <span className="block font-bold">{stretchLabel(nameCase(s.fromName, 'liveStop'), nameCase(s.toName, 'liveStop'))}</span>
              <span className="block text-[var(--text-secondary)]">{W.speedLine(s.kmh)}</span>
              {demoMinWeekdays != null && <span className="block text-xs text-[var(--text-dim)]">{W.speedBasedOnWeekdays(s.weekdays)}</span>}
              {STUCK_VIEW_SHOWN && s.stuck && s.stuck.minPerTrip > 0 && <span className="block text-[var(--text-secondary)]">{W.stuckLine(s.stuck.minPerTrip)}</span>}
            </button>
          </li>
        ))}
      </ul>
      {/* CIV-4234: stretches at a line end are left out of the ranking (shared/liveSpeedRank.ts), and the list says why. */}
      <p className="m-0 mt-1 text-xs leading-4 text-[var(--text-dim)]">{W.slowestLineEndNote}</p>
    </Widget>
  );
}
