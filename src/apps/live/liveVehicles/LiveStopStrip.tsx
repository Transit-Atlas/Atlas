import { useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { vehicleStopKeys, type VehicleCardStop } from '../../../../shared/vehicleCardModel';
import { LIVE_CARD_CHANGE_MS, LIVE_CARD_FOLDED_STOPS } from '../../../../shared/rules/live';
import { EASE_OUT_CURVE } from '../../../styles';
import { showAllStopsText } from '../components/routeStripModel';

export const slideIn: CSSProperties = { animation: `live-slide-in ${LIVE_CARD_CHANGE_MS}ms ${EASE_OUT_CURVE} both` };
export const fadeIn: CSSProperties = { animation: `live-fade-in ${LIVE_CARD_CHANGE_MS}ms ${EASE_OUT_CURVE} both` };

/** CIV-6092: the words that fold the strip back to its last few stops, paired with the route strips' own "Show all N stops" (routeStripModel). */
const SHOW_FEWER_STOPS = 'Show fewer stops';

/**
 * CIV-5300's stop strip, with CIV-5299's smooth changes (Ryan, "But 1"): a stop new to the strip slides in, a figure that
 * changes fades to its new value, and the first draw shows everything at once. CIV-6092 (Ryan: "u need to scroll in here
 * the stop names are small text"): no scroll box and no fixed height; stop names at the card's own text size; folded, the
 * strip lists the last few stops the vehicle left and the next stop, and its "Show all N stops" switch (the route strips'
 * own words and button, routeStripModel) opens the rest in place and folds it again.
 * A stop with a match on the map (`stopTarget` gives its composite id) is a button opening that stop's card through the
 * host's own stop-click path; a stop with no match stays plain text, never a dead button.
 */
export function LiveStopStrip({ stops, colour, stopTarget, onStopClick }: { stops: readonly VehicleCardStop[]; colour: (status: string | null | undefined) => string | undefined; stopTarget?: (stop: VehicleCardStop) => string | null; onStopClick?: (compositeId: string) => void }) {
  const keys = vehicleStopKeys(stops);
  const seen = useRef<Set<string> | null>(null);
  const [allStops, setAllStops] = useState(false);
  const listId = useId();
  const first = seen.current == null;
  const shown = seen.current ?? new Set(keys);
  useLayoutEffect(() => {
    seen.current = new Set(keys);
  });
  const left = stops.filter(st => !st.next);
  const next = stops.find(st => st.next);
  const visible = allStops || left.length <= LIVE_CARD_FOLDED_STOPS
    ? stops
    : [...left.slice(-LIVE_CARD_FOLDED_STOPS), ...(next ? [next] : [])];
  const visibleKeys = visible.map(st => keys[stops.indexOf(st)]);
  return (
    <>
      <ol id={listId} className="relative flex flex-col pl-4" data-testid="vehicle-stop-strip">
        <span aria-hidden="true" className="absolute left-1 top-2 bottom-2 w-0.5 bg-[var(--border-primary)]" />
        {visible.map((st, k) => {
          const key = visibleKeys[k];
          const target = stopTarget?.(st) ?? null;
          const name = <>{st.next && st.label ? `${st.label}: ` : ''}{st.name}</>;
          return (
            <li
              key={key}
              className="relative flex items-baseline gap-2 py-0.5 text-sm leading-snug"
              style={!first && !shown.has(key) ? slideIn : undefined}
            >
              <span
                aria-hidden="true"
                className="absolute -left-4 top-[5px] h-2.5 w-2.5 rounded-full"
                style={st.next ? { background: 'var(--bg-primary)', border: '1.5px solid var(--text-dim)' } : { background: colour(st.status) ?? 'var(--text-dim)' }}
              />
              {target ? (
                <button
                  type="button"
                  onClick={() => onStopClick?.(target)}
                  className={`min-w-0 rounded text-left hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${st.next ? 'font-bold' : ''} text-[var(--text-primary)]`}
                >{name}</button>
              ) : (
                <span className={`min-w-0 ${st.next ? 'font-bold' : ''} text-[var(--text-primary)]`}>{name}</span>
              )}
              {st.value && <span key={st.value} style={{ color: colour(st.status), ...(first ? {} : fadeIn) }} className="ml-auto shrink-0 font-black whitespace-nowrap">{st.value}</span>}
            </li>
          );
        })}
      </ol>
      {left.length > LIVE_CARD_FOLDED_STOPS && (
        <div className="pl-4">
          <button type="button" onClick={() => setAllStops(v => !v)} aria-expanded={allStops} aria-controls={listId} className="mt-0.5 text-xs font-bold text-[var(--accent)] hover:underline focus-visible:outline-2 focus-visible:outline-[var(--accent)]">
            {allStops ? SHOW_FEWER_STOPS : showAllStopsText(stops.length)}
          </button>
        </div>
      )}
    </>
  );
}
