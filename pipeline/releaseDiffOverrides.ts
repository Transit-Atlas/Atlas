/** Release diff gate: --allow overrides, the gate report and its writers (CIV-4129, split out of releaseDiff.ts). */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { GATE_FLAGS, gateLevelLabel, type GateFlag, type GateFlagName, type GateLevel, type HoldSort } from './releaseDiffRules.js';
import { agencySort } from './releaseDiffEvaluate.js';
import { pipelineRunDateYmd } from './pipelineTimeZone.js';

export const ALLOW_FLAG = '--allow';
export const ALLOW_DROP_FLAG = '--allow-drop';

export interface GateOverrides {
  /** `--allow-drop`: accept a reviewed drop for every agency in the run (unchanged meaning). */
  allowDrop: boolean;
  /** `slug:flag` pairs from `--allow slug:flag`, plus the active entries of config/gate-approvals.json. */
  allow: string[];
  /** CIV-5222: the approvals file's entries behind some of `allow`, by pair, so the gate can log each one it uses. */
  approvals?: Map<string, GateApproval>;
}

/** CIV-5222: a hold Ryan approved, kept in config/gate-approvals.json until its data is live. */
export interface GateApproval {
  slug: string;
  flag: string;
  /** His exact words. */
  quote: string;
  /** The Linear item where he gave them. */
  linear: string;
  /** YYYY-MM-DD. */
  approved: string;
  /** YYYY-MM-DD, the last day the gate takes it. */
  expires: string;
}

export const GATE_APPROVALS_FILE = resolve(import.meta.dirname, '..', 'config', 'gate-approvals.json');

/** Every entry in the approvals file, expired or not (the guard test reads them all). */
export function readGateApprovals(file: string = GATE_APPROVALS_FILE): GateApproval[] {
  if (!existsSync(file)) return [];
  return (JSON.parse(readFileSync(file, 'utf8')) as { approvals?: GateApproval[] }).approvals ?? [];
}

/** The entries the gate takes on `todayYmd` (YYYYMMDD, the run's date): those not yet past their expiry. */
export function activeGateApprovals(approvals: GateApproval[], todayYmd: string): GateApproval[] {
  return approvals.filter(a => a.expires.replaceAll('-', '') >= todayYmd);
}

/** CIV-7937: one line per entry past its expiry. The gate already ignores it; the line can come out of the file. */
export function expiredGateApprovalLines(approvals: GateApproval[], todayYmd: string): string[] {
  const active = new Set(activeGateApprovals(approvals, todayYmd));
  return approvals.filter(a => !active.has(a)).map(a => `Gate approval expired, ignored: ${a.slug}:${a.flag} (${a.linear}, expired ${a.expires}). Remove its line from config/gate-approvals.json, or renew it with Ryan's OK if its data isn't live.`);
}

/** `--allow` and `--allow-drop` from argv plus the approvals file's active entries on the run's date (CIV-5222). */
export function gateOverridesForRun(argv: string[], todayYmd: string = pipelineRunDateYmd()): ReturnType<typeof parseGateOverrides> {
  const approvals = readGateApprovals();
  for (const line of expiredGateApprovalLines(approvals, todayYmd)) console.warn(line);
  return withGateApprovals(parseGateOverrides(argv), activeGateApprovals(approvals, todayYmd));
}

/** The run's overrides with the active approvals added (CIV-5222); a pair already passed with --allow stays as it was. */
export function withGateApprovals<T extends GateOverrides>(overrides: T, approvals: GateApproval[]): T {
  const byPair = new Map(approvals.map(a => [`${a.slug}:${a.flag}`, a]));
  return { ...overrides, allow: [...new Set([...overrides.allow, ...byPair.keys()])], approvals: byPair };
}

/**
 * Pull `--allow <slug>:<flag>` (also `--allow=<slug>:<flag>`) and `--allow-drop`
 * out of argv. Returns the remaining args so callers never mistake an
 * override for a slug.
 */
export function parseGateOverrides(argv: string[]): GateOverrides & { rest: string[]; errors: string[] } {
  const allow: string[] = [];
  const rest: string[] = [];
  const errors: string[] = [];
  let allowDrop = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === ALLOW_DROP_FLAG) { allowDrop = true; continue; }
    let value: string | undefined;
    if (arg === ALLOW_FLAG) value = argv[++i];
    else if (arg.startsWith(`${ALLOW_FLAG}=`)) value = arg.slice(ALLOW_FLAG.length + 1);
    else { rest.push(arg); continue; }
    const match = /^([a-z0-9][a-z0-9-]*):([a-z-]+)$/.exec(value ?? '');
    if (!match) { errors.push(`${ALLOW_FLAG} expects <slug>:<flag>, got "${value ?? ''}"`); continue; }
    if (!(GATE_FLAGS as readonly string[]).includes(match[2])) {
      errors.push(`${ALLOW_FLAG} ${value}: unknown flag "${match[2]}" (one of ${GATE_FLAGS.join(', ')})`);
      continue;
    }
    allow.push(`${match[1]}:${match[2]}`);
  }
  return { allowDrop, allow, rest, errors };
}

/**
 * Errors for --allow overrides that name an agency the registry does not know. An approvals-file entry is not checked
 * here (its guard test checks the agency exists), so an agency later dropped from the registry never stops a publish.
 */
export function unknownOverrideSlugs(overrides: GateOverrides, knownSlugs: Iterable<string>): string[] {
  const known = new Set(knownSlugs);
  return overrides.allow
    .filter(pair => !overrides.approvals?.has(pair) && !known.has(pair.split(':')[0]))
    .map(pair => `${ALLOW_FLAG} ${pair}: unknown agency`);
}

/** Back to argv form, for forwarding overrides to a later command. */
export function overrideArgs(overrides: GateOverrides): string[] {
  return [...(overrides.allowDrop ? [ALLOW_DROP_FLAG] : []), ...overrides.allow.flatMap(pair => [ALLOW_FLAG, pair])];
}

export function isAllowed(f: GateFlag, overrides: GateOverrides): boolean {
  // CIV-3979: a reviewed drop covers the lines it loses (line-lost is that drop, line by line).
  const asDrop = f.flag === 'drop' || f.flag === 'line-lost';
  return overrides.allow.includes(`${f.slug}:${f.flag}`) || (asDrop && (overrides.allowDrop || overrides.allow.includes(`${f.slug}:drop`)));
}

export interface GateResult {
  flags: GateFlag[];
  /** Agencies with at least one red flag that was not allowed. */
  blocked: string[];
}

export function applyOverrides(flags: GateFlag[], overrides: GateOverrides): GateResult {
  const marked = flags.map(f => (f.level === 'red' && isAllowed(f, overrides) ? { ...f, allowed: true } : f));
  for (const f of marked) {
    const approval = f.allowed
      ? overrides.approvals?.get(`${f.slug}:${f.flag}`) ?? (f.flag === 'line-lost' ? overrides.approvals?.get(`${f.slug}:drop`) : undefined)
      : undefined;
    if (approval) console.log(`  Gate approval used: ${f.slug}:${f.flag} (${approval.linear}, Ryan: "${approval.quote}", until ${approval.expires})`);
  }
  const blocked = [...new Set(marked.filter(f => f.level === 'red' && !f.allowed).map(f => f.slug))].sort();
  return { flags: marked, blocked };
}

/**
 * CIV-6671: red flags that keep the agency on its live files at publish, instead of refusing the whole release. A future-start
 * agency's new timetable hasn't begun while its live one still runs (exo, Dec 21: "does not start until 20270104", live to
 * 20270103), so the accurate reading is the live one (CIV-6050, Ryan Dec 16: "1 and next"), as the refresh's own holds do.
 */
export const KEEP_LIVE_FLAGS: readonly GateFlagName[] = ['future-start'];

/** CIV-6671: the start the publish gate reads: the recorded first calendar service date, else feed_info's period start. */
export function publishServiceStart(serviceStart: string | null, feedStart: string | null): string | null {
  return serviceStart ?? feedStart;
}

/** CIV-6671: of the blocked agencies, those whose every unallowed red flag is a KEEP_LIVE_FLAGS one, and the rest. */
export function keepOnLive(result: GateResult): { keep: string[]; blocked: string[] } {
  const keep = result.blocked.filter(slug => result.flags.every(f => f.slug !== slug || f.level !== 'red' || f.allowed || KEEP_LIVE_FLAGS.includes(f.flag)));
  return { keep, blocked: result.blocked.filter(slug => !keep.includes(slug)) };
}

/** One-line refusal reason for a blocked agency, naming the override that would accept each flag. */
export function blockReason(slug: string, result: GateResult): string | null {
  const reds = result.flags.filter(f => f.slug === slug && f.level === 'red' && !f.allowed);
  if (!reds.length) return null;
  return `release diff gate: ${reds.map(f => `${f.flag}: ${f.message} (pass ${f.flag === 'drop' ? `${ALLOW_DROP_FLAG} or ` : ''}${ALLOW_FLAG} ${slug}:${f.flag} after review)`).join('; ')}`;
}

// ── Report ─────────────────────────────────────────────────────────────────

export interface GateReport {
  runId: string;
  command: string;
  generatedAt: string;
  checked: string[];
  overrides: GateOverrides;
  blocked: string[];
  flags: GateFlag[];
}

export function buildGateReport(runId: string, command: string, checked: string[], overrides: GateOverrides, result: GateResult): GateReport {
  return {
    runId,
    command,
    generatedAt: new Date().toISOString(),
    checked: [...checked].sort(),
    overrides,
    blocked: result.blocked,
    flags: [...result.flags].sort((a, b) => a.slug.localeCompare(b.slug) || a.flag.localeCompare(b.flag)),
  };
}

export function formatGateMarkdown(report: GateReport): string {
  const row = (f: GateFlag) => `| ${f.slug} | ${gateLevelLabel(f.level)}${f.allowed ? ' (allowed)' : ''}${f.sort && !f.allowed ? `, ${f.sort}` : ''} | ${f.flag} | ${f.message.replace(/\\/g, '\\\\').replace(/\|/g, '\\|')} |`;
  const labelTitle = (level: GateLevel): string => { const label = gateLevelLabel(level); return label.charAt(0).toUpperCase() + label.slice(1); };
  const section = (title: string, flags: GateFlag[]) => (flags.length
    ? [`## ${title}`, '', '| agency | level | flag | detail |', '|---|---|---|---|', ...flags.map(row), '']
    : [`## ${title}`, '', 'None.', '']);
  const reds = report.flags.filter(f => f.level === 'red');
  // CIV-3979: each held agency's outcome, so the report reads as the gate's own sorting.
  const held = [...new Set(reds.filter(f => !f.allowed).map(f => f.slug))].sort();
  const bySort = (sort: HoldSort) => held.filter(slug => agencySort(report.flags, slug) === sort);
  const publisher = bySort('publisher'), ryan = bySort('ryan');
  return [
    `# Release diff: ${report.runId}`,
    '',
    `Command: ${report.command}. Generated ${report.generatedAt}. ${report.checked.length} agencies checked against live data.`,
    `Overrides: ${overrideArgs(report.overrides).join(' ') || 'none'}.`,
    '',
    report.blocked.length
      ? `**Blocked (${report.blocked.length}):** ${report.blocked.join(', ')}. Nothing is published for these agencies until each held flag is fixed or accepted with \`${ALLOW_FLAG} <slug>:<flag>\` after review.`
      : '**No agency is blocked.**',
    '',
    ...(held.length ? [
      `Sorted by the gate (CIV-3979): ${report.checked.length - held.length} pass, ${publisher.length} held for the publisher (live data stays, an email issue is filed), ${ryan.length} for Ryan.`,
      ...(publisher.length ? [`- Publisher: ${publisher.join(', ')}`] : []),
      ...(ryan.length ? [`- Ryan: ${ryan.join(', ')}`] : []),
      '',
    ] : []),
    ...section(labelTitle('red'), reds),
    ...section(labelTitle('yellow'), report.flags.filter(f => f.level === 'yellow')),
  ].join('\n');
}

export function formatGateSummary(report: GateReport, paths: { md: string; json: string }): string {
  const reds = report.flags.filter(f => f.level === 'red');
  const yellows = report.flags.filter(f => f.level === 'yellow');
  const lines = [
    `Release diff gate (${report.command}): ${report.checked.length} agencies checked; flags: ${reds.filter(f => !f.allowed).length} held, ${reds.filter(f => f.allowed).length} held allowed, ${yellows.length} publishes, look at it.`,
    ...reds.map(f => `  ${gateLevelLabel(f.level)}${f.allowed ? ' (allowed)' : ''} ${f.slug}: ${f.flag} - ${f.message}`),
    ...yellows.map(f => `  ${gateLevelLabel(f.level)} ${f.slug}: ${f.flag} - ${f.message}`),
    report.blocked.length ? `  Blocked: ${report.blocked.join(', ')}` : '  Nothing blocked.',
    `  Report: ${paths.md}`,
  ];
  return lines.join('\n');
}

/** Write tmp/release-diff/<runId>.md and .json; returns their paths. */
export function writeGateReport(report: GateReport, dir = resolve('tmp/release-diff')): { md: string; json: string } {
  mkdirSync(dir, { recursive: true });
  const safe = report.runId.replace(/[^a-zA-Z0-9._-]/g, '_');
  const md = resolve(dir, `${safe}.md`);
  const json = resolve(dir, `${safe}.json`);
  writeFileSync(md, `${formatGateMarkdown(report)}\n`);
  writeFileSync(json, `${JSON.stringify(report, null, 2)}\n`);
  return { md, json };
}

/** Run id for commands that are not tied to a release id. */
export function gateRunId(command: string, now = new Date()): string {
  return `${command}-${now.toISOString().replace(/[:.]/g, '-')}`;
}
