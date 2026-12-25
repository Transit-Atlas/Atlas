/** CIV-7197: what the "is the map on screen" check reads from the page and what counts as hidden, apart from the browser so a unit test runs it. */
export interface MapReading {
  /** False when the page has no MapLibre map with a canvas. */
  found: boolean;
  /** The map's canvas and every element around it, inside out, with the styles that hide things. */
  chain: { name: string; display: string; visibility: string; opacity: number }[];
  /** The smaller of the map element and its canvas, each way. */
  width: number; height: number;
  viewport: { width: number; height: number };
  /** Of `points` spread over the screen, how many have the map on top. */
  hits: number; points: number;
}

/** The map is the page: at least this share of the screen each way. */
const MIN_SIZE = 0.5;
/** Panels and pills sit over parts of the map, never most of it. */
const MIN_HITS = 0.25;
const MIN_OPACITY = 0.5;

/** Read in the page. A string, not a function: tsx's helpers (__name) don't exist there. */
export const MAP_PROBE = `(() => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const map = document.querySelector('.maplibregl-map');
  const canvas = map && map.querySelector('.maplibregl-canvas');
  if (!canvas) return { found: false, chain: [], width: 0, height: 0, viewport, hits: 0, points: 0 };
  const chain = [];
  for (let el = canvas; el; el = el.parentElement) {
    const s = getComputedStyle(el);
    chain.push({ name: el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + [...el.classList].slice(0, 3).map(c => '.' + c).join(''), display: s.display, visibility: s.visibility, opacity: s.opacity === '' ? 1 : Number(s.opacity) });
  }
  const a = map.getBoundingClientRect(), b = canvas.getBoundingClientRect();
  const n = 7;
  let hits = 0;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const top = document.elementFromPoint((i + 0.5) * viewport.width / n, (j + 0.5) * viewport.height / n);
    if (top && map.contains(top)) hits++;
  }
  return { found: true, chain, width: Math.min(a.width, b.width), height: Math.min(a.height, b.height), viewport, hits, points: n * n };
})()`;

/** Every reason a reader would not see the map. Empty when it is on screen. */
export function mapHiddenProblems(r: MapReading): string[] {
  if (!r.found) return ['the page has no map'];
  const out: string[] = [];
  const gone = r.chain.find(e => e.display === 'none');
  if (gone) out.push(`display: none on ${gone.name}`);
  // Visibility is inherited and a child may turn it back on, so only the canvas's own value counts.
  const canvas = r.chain[0];
  if (canvas && canvas.visibility !== 'visible') out.push(`visibility: ${canvas.visibility} on the map`);
  const opacity = r.chain.reduce((all, e) => all * e.opacity, 1);
  if (opacity < MIN_OPACITY) out.push(`opacity ${opacity.toFixed(2)} on the map (${r.chain.filter(e => e.opacity < 1).map(e => e.name).join(', ')})`);
  if (r.width < r.viewport.width * MIN_SIZE || r.height < r.viewport.height * MIN_SIZE) out.push(`the map is ${Math.round(r.width)} x ${Math.round(r.height)} on a ${r.viewport.width} x ${r.viewport.height} screen`);
  if (r.hits < r.points * MIN_HITS) out.push(`the map is on top at only ${r.hits} of ${r.points} places on the screen`);
  return out;
}
