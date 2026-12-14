/**
 * CIV-5570: what one publish changed, per agency and in total. Reads two published releases through the release gate's
 * own functions (pipeline/releaseDiff*.ts), so a line, a rename and a change mean here what they mean at the gate:
 * a line is lineKeyOf (short name, or route id without one); removed and added come from lostLines and renameOf; a
 * rename counts as unchanged; changed is a tier, a span (spanShiftEntries) or a shape difference on a line both have.
 */
import { lostLines, renameOf, spanShiftEntries } from '../../pipeline/releaseDiffChecks.js';
import { publicTier, routeIdOfSignature } from '../../pipeline/releaseDiffRules.js';
import type { ArtifactSummary } from '../../pipeline/releaseDiffSummary.js';

export interface AgencyChange {
  slug: string;
  lines: { before: number; after: number };
  added: number;
  removed: number;
  /** Lines the gate reads as renamed: counted as unchanged, listed so the count reconciles. */
  renamed: number;
  /** Lines gone from the output that resume later in the feed (a seasonal pause): neither removed nor added. */
  paused: number;
  /** Lines in both releases that differ: `total` counts a line once however many ways it differs. */
  changed: { total: number; tier: number; span: number; shape: number };
  /** Whether the agency's feed changed (a new schedule), or not (an Atlas code or settings fix); null when unknown. */
  feedChanged: boolean | null;
  feed: { before: string | null; after: string | null };
}

export interface ReleaseRef { id: string; generatedAt: string | null; codeVersion: string | null }

export interface ChangeRecord {
  version: 1;
  at: string;
  releases: { from: ReleaseRef; to: ReleaseRef };
  agencies: AgencyChange[];
  totals: {
    agenciesChecked: number;
    agenciesChanged: number;
    /** Agencies changed with a new feed vs with the same feed (an Atlas fix) vs not known. */
    scheduleChanges: number;
    atlasFixes: number;
    unknownCause: number;
    added: number;
    removed: number;
    renamed: number;
    changed: number;
    /** added minus removed. */
    net: number;
    linesBefore: number;
    linesAfter: number;
  };
}

/**
 * CIV-5570: the identity of the feed an agency file was built from: its builtFrom stamp's main zip key plus each
 * supplemental's. Null when the file has no feed key (built before the stamp), so the cause is unknown, never "same".
 */
export function feedIdentity(file: { builtFrom?: unknown }): string | null {
  const built = file.builtFrom as { feed?: unknown; supplementalFeeds?: unknown } | undefined;
  if (typeof built?.feed !== 'string' || !built.feed) return null;
  const supplemental = Array.isArray(built.supplementalFeeds) ? built.supplementalFeeds.filter((k): k is string => typeof k === 'string') : [];
  return [built.feed, ...supplemental].join('+');
}

export interface AgencyInput {
  slug: string;
  before: ArtifactSummary | null;
  after: ArtifactSummary | null;
  feedBefore: string | null;
  feedAfter: string | null;
}

const linesOf = (summary: ArtifactSummary | null): Set<string> => new Set((summary?.routeSignatures ?? []).map(routeIdOfSignature));

function signaturesByLine(summary: ArtifactSummary): Map<string, string> {
  const byLine = new Map<string, string[]>();
  for (const sig of summary.routeSignatures) {
    const line = routeIdOfSignature(sig);
    (byLine.get(line) ?? byLine.set(line, []).get(line)!).push(sig);
  }
  return new Map([...byLine].map(([line, sigs]) => [line, sigs.sort().join('\n')]));
}

/** One agency's change between two summaries, or null when its published content is identical. */
export function compareAgency(input: AgencyInput, empty: ArtifactSummary): AgencyChange | null {
  const before = input.before ?? empty;
  const after = input.after ?? empty;
  if (input.before && input.after && before.contentHash === after.contentHash) return null;
  const beforeLines = linesOf(before), afterLines = linesOf(after);
  const newLines = [...afterLines].filter(line => !beforeLines.has(line)).sort();
  const lost = lostLines(before, after);
  const renamedTargets = new Set<string>();
  let renamed = 0, removed = 0;
  for (const entry of lost) {
    if (entry.pass === 'renamed') {
      renamed++;
      const target = renameOf(before, after, entry.line, newLines);
      if (target) renamedTargets.add(target.line);
    } else removed++;
  }
  const added = newLines.filter(line => !renamedTargets.has(line)).length;
  const missing = [...beforeLines].filter(line => !afterLines.has(line)).length;
  const paused = missing - lost.length;
  const renamedFrom = new Set(lost.filter(entry => entry.pass === 'renamed').map(entry => entry.line));
  const shapesBefore = signaturesByLine(before), shapesAfter = signaturesByLine(after);
  const spanLines = new Set(spanShiftEntries(before, after).map(entry => entry.routeId));
  const tier = new Set<string>(), span = new Set<string>(), shape = new Set<string>();
  for (const line of beforeLines) {
    if (!afterLines.has(line) || renamedFrom.has(line)) continue;
    if (publicTier(before.weekdayTiers[line]) !== publicTier(after.weekdayTiers[line])) tier.add(line);
    if (spanLines.has(line)) span.add(line);
    if (shapesBefore.get(line) !== shapesAfter.get(line)) shape.add(line);
  }
  const feedChanged = input.feedBefore == null || input.feedAfter == null ? null : input.feedBefore !== input.feedAfter;
  return {
    slug: input.slug,
    lines: { before: beforeLines.size, after: afterLines.size },
    added, removed, renamed, paused,
    changed: { total: new Set([...tier, ...span, ...shape]).size, tier: tier.size, span: span.size, shape: shape.size },
    feedChanged,
    feed: { before: input.feedBefore, after: input.feedAfter },
  };
}

export function buildChangeRecord(from: ReleaseRef, to: ReleaseRef, at: string, inputs: AgencyInput[], empty: ArtifactSummary): ChangeRecord {
  const agencies = inputs.map(input => compareAgency(input, empty)).filter((a): a is AgencyChange => a !== null).sort((a, b) => a.slug.localeCompare(b.slug));
  const sum = (pick: (a: AgencyChange) => number) => agencies.reduce((total, a) => total + pick(a), 0);
  const added = sum(a => a.added), removed = sum(a => a.removed);
  return {
    version: 1,
    at,
    releases: { from, to },
    agencies,
    totals: {
      agenciesChecked: inputs.length,
      agenciesChanged: agencies.length,
      scheduleChanges: agencies.filter(a => a.feedChanged === true).length,
      atlasFixes: agencies.filter(a => a.feedChanged === false).length,
      unknownCause: agencies.filter(a => a.feedChanged === null).length,
      added, removed,
      renamed: sum(a => a.renamed),
      changed: sum(a => a.changed.total),
      net: added - removed,
      linesBefore: inputs.reduce((total, i) => total + linesOf(i.before).size, 0),
      linesAfter: inputs.reduce((total, i) => total + linesOf(i.after).size, 0),
    },
  };
}
