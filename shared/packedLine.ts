/** CIV-6170: a line's places as short text, exact to the six decimals the Live analysis writes, for the files Live's readers open (liveGapsFile, liveNetworkFile). */
/** Places to six decimals, as the analysis writes them: at five, 28 of 1,280 readings came out different. */
const SCALE = 1e6;

function packNumber(n: number): string {
  let v = n < 0 ? ~(n << 1) : n << 1;
  let out = '';
  while (v >= 0x20) { out += String.fromCharCode((0x20 | (v & 0x1f)) + 63); v >>= 5; }
  return out + String.fromCharCode(v + 63);
}
function unpackNumbers(text: string): number[] {
  const out: number[] = [];
  let v = 0, shift = 0;
  for (let i = 0; i < text.length; i++) {
    const b = text.charCodeAt(i) - 63;
    v |= (b & 0x1f) << shift;
    if (b >= 0x20) { shift += 5; continue; }
    out.push(v & 1 ? ~(v >> 1) : v >> 1);
    v = 0; shift = 0;
  }
  return out;
}

/** A line as text: each place as its step from the one before. */
export function packLine(line: readonly (readonly [number, number])[]): string {
  let x = 0, y = 0, out = '';
  for (const [lon, lat] of line) {
    const nx = Math.round(lon * SCALE), ny = Math.round(lat * SCALE);
    out += packNumber(nx - x) + packNumber(ny - y);
    x = nx; y = ny;
  }
  return out;
}
/** The line packLine wrote, exactly. */
export function unpackLine(text: string): [number, number][] {
  const n = unpackNumbers(text), out: [number, number][] = [];
  let x = 0, y = 0;
  for (let i = 0; i + 1 < n.length; i += 2) { x += n[i]; y += n[i + 1]; out.push([x / SCALE, y / SCALE]); }
  return out;
}
