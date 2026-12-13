import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { vehicleStopKeys, type VehicleCardStop } from '../../../../shared/vehicleCardModel';
import { LIVE_CARD_CHANGE_MS, LIVE_CARD_STRIP_ROWS } from '../../../../shared/rules/live';
import { EASE_OUT_CURVE } from '../../../styles';

/** One strip row's height in px (text-xs, leading-snug, py-0.5): the strip's fixed height is LIVE_CARD_STRIP_ROWS of these. */
const ROW_PX = 21;

export const slideIn: CSSProperties = { animation: `live-slide-in ${LIVE_CARD_CHANGE_MS}ms ${EASE_OUT_CURVE} both` };
export const fadeIn: CSSProperties = { animation: `live-fade-in ${LIVE_CARD_CHANGE_MS}ms ${EASE_OUT_CURVE} both` };

/**
 * CIV-5300's stop strip, with CIV-5299's smooth changes (Ryan, "But 1"): a stop new to the strip slides in, a figure that
 * changes fades to its new value, and the strip keeps a fixed height once the trip has earlier stops, scrolled to the
 * next stop unless the reader scrolled up, so the card neither grows nor jumps on each 15 s update. The first draw shows
 * everything at once.
 */
export function LiveStopStrip({ stops, colour }: { stops: readonly VehicleCardStop[]; colour: (status: string | null | undefined) => string | undefined }) {
  const keys = vehicleStopKeys(stops);
  const seen = useRef<Set<string> | null>(null);
  const box = useRef<HTMLOListElement>(null);
  const pinned = useRef(true);
  const first = seen.current == null;
  const shown = seen.current ?? new Set(keys);
  useLayoutEffect(() => {
    seen.current = new Set(keys);
    const el = box.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  });
  const fixed = stops.some(st => !st.next);
  return (
    <ol
      ref={box}
      onScroll={e => { const el = e.currentTarget; pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < ROW_PX; }}
      className="relative flex flex-col overflow-y-auto pl-4"
      style={fixed ? { height: LIVE_CARD_STRIP_ROWS * ROW_PX } : undefined}
      data-testid="vehicle-stop-strip"
    >
      <span aria-hidden="true" className="absolute left-1 top-2 bottom-2 w-0.5 bg-[var(--border-primary)]" />
      {stops.map((st, k) => (
        <li
          key={keys[k]}
          className={`relative flex items-baseline gap-2 py-0.5 text-xs leading-snug ${k === 0 ? 'mt-auto' : ''}`}
          style={!first && !shown.has(keys[k]) ? slideIn : undefined}
        >
          <span
            aria-hidden="true"
            className="absolute -left-4 top-[5px] h-2.5 w-2.5 rounded-full"
            style={st.next ? { background: 'var(--bg-primary)', border: '1.5px solid var(--text-dim)' } : { background: colour(st.status) ?? 'var(--text-dim)' }}
          />
          <span className={`min-w-0 ${st.next ? 'font-bold' : ''} text-[var(--text-primary)]`}>{st.next && st.label ? `${st.label}: ` : ''}{st.name}</span>
          {st.value && <span key={st.value} style={{ color: colour(st.status), ...(first ? {} : fadeIn) }} className="ml-auto shrink-0 font-black whitespace-nowrap">{st.value}</span>}
        </li>
      ))}
    </ol>
  );
}
