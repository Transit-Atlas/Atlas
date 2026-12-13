/**
 * CIV-5077: lowers shared/rules/__tests__/rulesBoundaryAllowlist.ts to today's counts, as the other shrink-only baselines'
 * --shrink does. Merges run it (scripts/ops/shrink-baselines.sh), so a branch that moves a copy into shared/rules/ never
 * edits the allowlist, and parallel branches stop conflicting over it. It never raises a count or adds a row. A row left
 * with no copies is deleted, with the comment lines right above it. Prints nothing; the merge reports changed files.
 *   npx tsx scripts/audit/shrink-rules-boundary.ts
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, scanRules } from '../../shared/rules/__tests__/rulesBoundaryScan';

const FILE = join(ROOT, 'shared/rules/__tests__/rulesBoundaryAllowlist.ts');
const ROW = /^(\s*)'([^']+)': \{([^}]*)\},?\s*$/;

/** The allowlist text with each row lowered to `found` (rows with nothing left dropped, with their comments). */
export function shrinkAllowlist(text: string, found: Record<string, Partial<Record<string, number>>>): string {
  const out: string[] = [];
  for (const line of text.split('\n')) {
    const m = ROW.exec(line);
    if (!m) { out.push(line); continue; }
    const kinds = [...m[3].matchAll(/'([\w-]+)': (\d+)/g)]
      .map(([, kind, n]) => [kind, Math.min(Number(n), found[m[2]]?.[kind] ?? 0)] as const).filter(([, n]) => n > 0);
    if (kinds.length) {
      out.push(`${m[1]}'${m[2]}': { ${kinds.map(([k, n]) => `'${k}': ${n}`).join(', ')} },`);
      continue;
    }
    while (out.length && /^\s*\/\//.test(out[out.length - 1])) out.pop();
  }
  return out.join('\n');
}

if (process.argv[1]?.endsWith('shrink-rules-boundary.ts')) {
  const text = readFileSync(FILE, 'utf8');
  const next = shrinkAllowlist(text, scanRules());
  if (next !== text) writeFileSync(FILE, next);
}
