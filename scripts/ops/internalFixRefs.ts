/**
 * CIV-5321: bugs live in Transit-Atlas/Atlas-Internal, but fixes land in Transit-Atlas/Atlas, so a bare "Fixes #N" in an
 * Atlas commit points GitHub at the public repo and the Internal issue stays open. The full form
 * "Fixes Transit-Atlas/Atlas-Internal#N" closes across repos; this reads both forms out of a commit message so the
 * commit-msg hook can warn on the bare one and the push backstop (close-internal-fixes.ts) can close what GitHub left open.
 */

import { ISSUES_REPO } from '../agents/lib/github';

export const INTERNAL_REPO = ISSUES_REPO;

export interface FixRefs {
  /** Issue numbers named in the full form, Transit-Atlas/Atlas-Internal#N. */
  full: number[];
  /** Issue numbers named bare, #N, which GitHub reads as the public repo's. */
  bare: number[];
}

const KEYWORD = String.raw`\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\b:?\s+`;
const REF = String.raw`(?:Transit-Atlas\/Atlas-Internal)?#\d+`;
/** A closing keyword, then one ref or a list of them ("Fixes #1660, #1619 and #12"). */
const CLOSING = new RegExp(`${KEYWORD}(${REF}(?:\\s*(?:,|and|&)\\s*(?:${KEYWORD})?${REF})*)`, 'gi');

/** The issues a commit message says it fixes or closes, by form. */
export function fixRefs(message: string): FixRefs {
  const full = new Set<number>(), bare = new Set<number>();
  for (const m of message.matchAll(CLOSING)) {
    for (const r of m[1].matchAll(/(Transit-Atlas\/Atlas-Internal)?#(\d+)/gi)) (r[1] ? full : bare).add(Number(r[2]));
  }
  return { full: [...full].sort((a, b) => a - b), bare: [...bare].sort((a, b) => a - b) };
}
