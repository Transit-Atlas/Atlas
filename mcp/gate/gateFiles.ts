/**
 * CIV-3199: the MCP deploy gate's file shapes and its pin comparison (gate.ts runs it; scripts/__tests__/mcpGate.test.ts guards it).
 */

/** The manager's cap (2026-12-10): a roll stays under about 5 MB, so the public repo never carries a big network's files. */
export const GATE_DATA_CAP_BYTES = 5_000_000;

export interface GateSnapshot {
  /** The release the files were taken from (set by --roll). */
  releaseId: string;
  rolledAt: string;
  /** The clock every "now" answer reads (unix seconds, ATLAS_MCP_NOW_AT). */
  nowAt: number;
  /** Open agencies only (shared/rules/redistribution.ts); `timetable` adds the agency's timetable file (trip times, stop rows by clock time). */
  agencies: Array<{ slug: string; timetable?: boolean; why: string }>;
  /** Catalog rows only, no files: agencies closed to other tools, so the gate pins the MCP's refusal for them. */
  catalogOnly?: string[];
}

export interface GateCall {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  /** What the call covers, for whoever reads a failure. */
  why: string;
}

export interface GatePin { id: string; ok: boolean; text: string }

export interface GateDiff {
  changed: Array<{ id: string; before: GatePin; after: GatePin }>;
  added: GatePin[];
  removed: GatePin[];
  text(): string;
  markdown(releaseId: string): string;
}

/** The first line where two answers part, with a line of context each side, for a readable failure. */
function firstDifference(a: string, b: string): string {
  const x = a.split('\n'), y = b.split('\n');
  let i = 0;
  while (i < x.length && i < y.length && x[i] === y[i]) i++;
  const show = (lines: string[]) => lines.slice(Math.max(0, i - 1), i + 2).map(l => (l.length > 220 ? `${l.slice(0, 220)}…` : l)).join('\n      ');
  return `line ${i + 1}\n    pinned: ${show(x)}\n    now:    ${show(y)}`;
}

export function gateDiff(pins: readonly GatePin[], got: readonly GatePin[], only: ReadonlySet<string> | null): GateDiff {
  const pinned = new Map(pins.map(p => [p.id, p]));
  const seen = new Set(got.map(g => g.id));
  const changed = got.flatMap(g => { const p = pinned.get(g.id); return p && (p.text !== g.text || p.ok !== g.ok) ? [{ id: g.id, before: p, after: g }] : []; });
  const added = got.filter(g => !pinned.has(g.id));
  const removed = pins.filter(p => !seen.has(p.id) && (!only || only.has(p.id)));
  return {
    changed, added, removed,
    text: () => [
      ...changed.map(c => `✗ ${c.id}${c.before.ok !== c.after.ok ? ` (was ${c.before.ok ? 'an answer' : 'an error'}, now ${c.after.ok ? 'an answer' : 'an error'})` : ''}: ${firstDifference(c.before.text, c.after.text)}`),
      ...added.map(a => `+ ${a.id}: no pin yet`),
      ...removed.map(r => `- ${r.id}: pinned, but no longer in calls.json`),
    ].join('\n'),
    markdown: releaseId => [
      `# MCP gate: answers changed by this update`,
      '',
      `Snapshot ${releaseId}. ${changed.length} changed, ${added.length} new, ${removed.length} gone. Read each before merging (CIV-3199).`,
      '',
      ...changed.flatMap(c => [`## ${c.id}`, '', '```diff', ...c.before.text.split('\n').map(l => `- ${l}`), ...c.after.text.split('\n').map(l => `+ ${l}`), '```', '']),
      ...(added.length ? ['## New calls', '', ...added.map(a => `- ${a.id}`), ''] : []),
      ...(removed.length ? ['## Calls taken out', '', ...removed.map(r => `- ${r.id}`), ''] : []),
    ].join('\n'),
  };
}
