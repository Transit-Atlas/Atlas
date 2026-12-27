/** CIV-6984: the pure half of card-compare. One side's outputs are [kind, key, value] lines; two sides are compared by kind and key. */
export const KINDS = ['card rows', 'shared line', 'hovered hours', 'list text', 'dot colours', 'hide occasional', 'frequency filter', 'stop cards', 'mcp'] as const;
export type Kind = (typeof KINDS)[number];
export type Line = [Kind, string, string];

export interface Change { kind: Kind; slug: string; key: string; base: string | null; change: string | null }
export interface Tally { compared: Partial<Record<Kind, number>>; changed: Partial<Record<Kind, number>>; errors: number; examples: Change[] }

export const EXAMPLES_PER_KIND = 20;
export const emptyTally = (): Tally => ({ compared: {}, changed: {}, errors: 0, examples: [] });

/** A key written twice on one side keeps both values, so a second row can never hide behind the first. */
export function byKey(lines: readonly Line[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const [kind, key, value] of lines) {
    const id = JSON.stringify([kind, key]);
    const had = out.get(id);
    out.set(id, had === undefined ? value : `${had} || ${value}`);
  }
  return out;
}

/** Adds one agency's two sides to the tally. A value only one side has is a change. `each` gets every change, past the tally's examples. */
export function compareOutputs(tally: Tally, slug: string, base: readonly Line[], change: readonly Line[], each?: (c: Change) => void): void {
  const b = byKey(base), c = byKey(change);
  for (const id of new Set([...b.keys(), ...c.keys()])) {
    const [kind, key] = JSON.parse(id) as [Kind, string];
    const x = b.get(id) ?? null, y = c.get(id) ?? null;
    tally.compared[kind] = (tally.compared[kind] ?? 0) + 1;
    // An output neither side could work out is not proof the two agree.
    if (x?.startsWith('ERROR') || y?.startsWith('ERROR')) tally.errors++;
    if (x === y) continue;
    tally.changed[kind] = (tally.changed[kind] ?? 0) + 1;
    each?.({ kind, slug, key, base: x, change: y });
    if (tally.examples.filter(e => e.kind === kind).length < EXAMPLES_PER_KIND) tally.examples.push({ kind, slug, key, base: x, change: y });
  }
}

export function mergeTallies(tallies: readonly Tally[]): Tally {
  const out = emptyTally();
  for (const t of tallies) {
    for (const k of KINDS) {
      if (t.compared[k]) out.compared[k] = (out.compared[k] ?? 0) + t.compared[k];
      if (t.changed[k]) out.changed[k] = (out.changed[k] ?? 0) + t.changed[k];
    }
    out.errors += t.errors;
    for (const e of t.examples) if (out.examples.filter(x => x.kind === e.kind).length < EXAMPLES_PER_KIND) out.examples.push(e);
  }
  return out;
}

/** Why a run proves nothing or finds a difference; empty only when every asked kind compared something and nothing differed. */
export function failures(tally: Tally, kinds: readonly Kind[], skipped: readonly string[]): string[] {
  const out: string[] = [];
  for (const k of kinds) {
    if (!tally.compared[k]) out.push(`${k}: nothing was compared`);
    if (tally.changed[k]) out.push(`${k}: ${tally.changed[k]} of ${tally.compared[k]} differ`);
  }
  if (tally.errors) out.push(`${tally.errors} outputs could not be worked out on one side or both`);
  if (skipped.length) out.push(`${skipped.length} agencies not compared: ${skipped.slice(0, 10).join(', ')}`);
  return out;
}

/**
 * CIV-7205: what each agency with no route file means. One the release lists (`listed`, its MCP manifest) or one that is no
 * agency of ours (`known`, index.json) was never compared, so the run fails; one of ours the release doesn't list yet is new.
 */
export function sortNoFile(noFile: readonly string[], listed: ReadonlySet<string>, known: ReadonlySet<string>): { failed: string[]; unreleased: string[] } {
  const failed: string[] = [], unreleased: string[] = [];
  for (const slug of noFile) {
    if (listed.has(slug)) failed.push(`${slug} (the release lists it but has no route file)`);
    else if (!known.has(slug)) failed.push(`${slug} (no agency by that name)`);
    else unreleased.push(slug);
  }
  return { failed, unreleased };
}

/** Where two long strings first differ, with a little before it. */
export function excerpt(a: string | null, b: string | null, width = 160): [string, string] {
  if (a == null || b == null) return [(a ?? 'none').slice(0, width), (b ?? 'none').slice(0, width)];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  const from = Math.max(0, i - 40);
  return [a.slice(from, from + width), b.slice(from, from + width)];
}

/** JSON with sorted keys and no functions, so the same reading prints the same way whatever order it was built in. */
export function stable(value: unknown): string {
  return JSON.stringify(value, (_k, v: unknown) => (v && typeof v === 'object' && !Array.isArray(v)
    ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)))
    : v)) ?? 'undefined';
}
