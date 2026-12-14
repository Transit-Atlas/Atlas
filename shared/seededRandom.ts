/**
 * CIV-5316: the one seeded random generator (mulberry32) and Fisher-Yates shuffle, shared by the audit scripts
 * and the MCP round draw, so the same seed always gives the same sample and the same round.
 */

/** Seeded random numbers in [0, 1): the same seed always returns the same sequence. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6D2B79F5) | 0;
    let t = Math.imul(state ^ state >>> 15, 1 | state);
    t ^= t + Math.imul(t ^ t >>> 7, 61 | t);
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

/** Fisher-Yates shuffle of a copy of `items`, drawing from `random` (e.g. `seededRandom(seed)`). */
export function seededShuffle<T>(items: readonly T[], random: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
