/**
 * CIV-5734 (Ryan: "when i hover my hosue over it the pointer doesnt change feel like this is not the first time i said this";
 * "is this an issue elsewhere in the app too do we need to refactor"): the one place any map sets its hover cursor. Each
 * layer that answers a click adds its own test (addMapPointerTest); one mousemove handler per map shows the pointer when any
 * test hits, else the map's own hand. Before, four handlers each set the cursor, and the last one to run won: on Studio Live
 * the vehicle hover (run a frame later) cleared the pointer Studio's own lines had set, since the main map's rule
 * (mapCursorAt, CIV-5458) doesn't know a page's layers. No map writes style.cursor anywhere else (mapPointerGuard test).
 */
import type * as maplibregl from 'maplibre-gl';

type Point = { x: number; y: number };
export type MapPointerTest = (point: Point) => boolean;

type PointerMap = Pick<maplibregl.Map, 'getCanvas' | 'on' | 'off'>;

interface Entry { tests: Set<MapPointerTest>; at: Point | null; detach: () => void; frame: number | null }
const entries = new WeakMap<object, Entry>();

function apply(map: PointerMap, entry: Entry): void {
  const at = entry.at;
  const pointer = at != null && [...entry.tests].some(test => test(at));
  try { map.getCanvas().style.cursor = pointer ? 'pointer' : ''; } catch { /* the map is gone */ }
}

/** Cancels a queued test pass, if any (the map is gone or a synchronous apply supersedes it). */
function cancelFrame(entry: Entry): void {
  const frame = entry.frame;
  if (frame == null) return;
  entry.frame = null;
  try { cancelAnimationFrame(frame); } catch { /* no frame clock here */ }
}

/** Applies now, dropping any queued pass: leaving, refreshing and test removal must not wait a frame. */
function applyNow(map: PointerMap, entry: Entry): void {
  cancelFrame(entry);
  apply(map, entry);
}

/** Adds a layer's hover test to the map's one cursor; returns the remover (call it where the layer goes). */
export function addMapPointerTest(map: PointerMap, test: MapPointerTest): () => void {
  let entry = entries.get(map);
  if (!entry) {
    const e: Entry = { tests: new Set(), at: null, detach: () => {}, frame: null };
    // One test pass per frame, at the newest point: mousemove can fire far more often than the screen
    // paints, and each pass queries the map's rendered features. The cursor only paints on a frame
    // anyway, so coalescing changes nothing on screen (the Live vehicle tip picks the same way).
    const onMove = (ev: maplibregl.MapMouseEvent) => {
      e.at = ev.point;
      if (e.frame != null) return; // a pass is already queued for this frame; it reads the newest point
      if (typeof requestAnimationFrame !== 'function') { apply(map, e); return; }
      e.frame = requestAnimationFrame(() => { e.frame = null; apply(map, e); });
    };
    const onOut = () => { e.at = null; applyNow(map, e); };
    map.on('mousemove', onMove);
    map.on('mouseout', onOut);
    e.detach = () => { cancelFrame(e); map.off('mousemove', onMove); map.off('mouseout', onOut); };
    entries.set(map, e);
    entry = e;
  }
  const own = entry;
  own.tests.add(test);
  return () => {
    own.tests.delete(test);
    if (own.tests.size === 0) {
      own.detach();
      entries.delete(map);
      try { map.getCanvas().style.cursor = ''; } catch { /* the map is gone */ }
    } else applyNow(map, own);
  };
}

/** Shows the cursor again at the last pointer position: for a test whose answer changes later (a vehicle picked a frame on). */
export function refreshMapPointer(map: PointerMap): void {
  const entry = entries.get(map);
  if (entry) applyNow(map, entry);
}
