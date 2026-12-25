/**
 * Three checks on every call's arguments, against the tool's own schema, for both servers (serverTools.ts):
 * - Transit-Atlas/Atlas-Internal#1707: a value the tool can't use (day "Holiday", period "all night", every -5, limit 0, count
 *   20, kind "tram") is an input error naming the argument and what it takes, never replaced or clamped silently. An enum
 *   value in another case ("weekday") reads as listed.
 * - Transit-Atlas/Atlas-Internal#1670 (CIV-5359): an agency left out or sent empty ("") says it is missing, instead of
 *   being read as a name ('"" matches several agencies').
 * - Transit-Atlas/Atlas-Internal#1634: an argument the tool doesn't take (route_frequency's period: "now") is named in the
 *   answer as ignored, so an answer is never read as if it used it.
 */
import { inputError } from '../shared/mcpInputError';
import { LIST_PAGE_MAX, SPEED_LIST_MAX } from '../shared/rules/limits';
import { CUTOFF_LIMITS, STOP_NOW_MAX_ARRIVALS } from '../shared/rules/live';
import { DAY_TYPES } from '../shared/rules/days';
import { MCP_ANSWER_NOTES } from './answerNotes';
import type { Args } from './toolHelpers';

type Schema = { properties?: Record<string, unknown>; required?: readonly string[] };
type Prop = { type?: string | readonly string[]; enum?: readonly unknown[] };

/** #1707: the range each numeric argument takes; `above` is exclusive, `min` and `max` inclusive. Per tool where it differs. */
type Range = { above?: number; min?: number; max?: number };
const NUMBER_RANGES: Record<string, Range> = {
  every: { above: 0 }, km: { above: 0 }, metres: { above: 0 }, gapped_factor: { min: CUTOFF_LIMITS.gappedFactor.min },
  bunched_within_min: { min: 0 }, late_after_min: { min: 0 }, early_before_min: { min: 0 },
  limit: { min: 1 }, offset: { min: 0 }, min_routes: { min: 1 }, max_routes: { min: 1 },
};
const TOOL_RANGES: Record<string, Record<string, Range>> = {
  // The paged lists (pageOf) hold at most LIST_PAGE_MAX rows; stop_now lists at most STOP_NOW_MAX_ARRIVALS arrivals.
  service_amounts: { limit: { min: 1, max: LIST_PAGE_MAX } }, route_standards: { limit: { min: 1, max: LIST_PAGE_MAX } },
  schedule_changes: { limit: { min: 1, max: LIST_PAGE_MAX } }, stop_now: { count: { min: 1, max: STOP_NOW_MAX_ARRIVALS } },
  // #1710 (D2): the speed lists hold at most SPEED_LIST_MAX rows; a higher limit was cut to it silently.
  route_speed: { limit: { min: 1, max: SPEED_LIST_MAX } }, network_slow_spots: { limit: { min: 1, max: SPEED_LIST_MAX } },
};
const rangeText = (r: Range) => [r.above != null ? `over ${r.above}` : null, r.min != null ? `at least ${r.min}` : null, r.max != null ? `at most ${r.max}` : null].filter(Boolean).join(' and ');

/**
 * #1707: the call's arguments with each enum value read as listed ("weekday" as "Weekday", "AM peak (6–9 AM)" as "AM peak"),
 * or an input error naming the first value the tool can't use.
 */
export function checkedValues(tool: string, schema: Schema | undefined, args: Args): Args {
  const out: Args = { ...args };
  for (const [k, v] of Object.entries(args)) {
    const p = schema?.properties?.[k] as Prop | undefined;
    if (!p || v == null) continue;
    // The text "undefined" or "null", or a blank, is a value left out: the tool says it is missing (CIV-4418).
    if (typeof v === 'string' && ['', 'undefined', 'null'].includes(v.trim())) { delete out[k]; continue; }
    const leaveOut = !schema?.required?.includes(k);
    const types = ([] as string[]).concat(p.type ?? []);
    if (p.enum && typeof v === 'string') {
      const t = v.trim().toLowerCase();
      const hit = p.enum.find(e => String(e).toLowerCase() === t) ?? p.enum.find(e => t.startsWith(`${String(e).toLowerCase()} (`));
      // A day type sent as a part of the day says to pass it as day (CIV-4418).
      const dayInstead = hit === undefined && k.endsWith('period') ? DAY_TYPES.find(d => d.toLowerCase() === t) : undefined;
      if (dayInstead) throw inputError(MCP_ANSWER_NOTES.dayAsPeriod(dayInstead, p.enum.map(String)));
      if (hit === undefined) throw inputError(MCP_ANSWER_NOTES.badArgument(k, v, `one of ${p.enum.map(String).join(', ')}`, leaveOut));
      out[k] = hit;
      continue;
    }
    if (p.enum && typeof v === 'number') {
      if (!p.enum.includes(v)) throw inputError(MCP_ANSWER_NOTES.badArgument(k, v, `one of ${p.enum.map(String).join(', ')}`, leaveOut));
      continue;
    }
    if (types.includes('number') && !types.includes('string')) {
      const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
      const r = TOOL_RANGES[tool]?.[k] ?? NUMBER_RANGES[k];
      const ok = Number.isFinite(n) && (!r || ((r.above == null || n > r.above) && (r.min == null || n >= r.min) && (r.max == null || n <= r.max)));
      if (!ok) throw inputError(MCP_ANSWER_NOTES.badArgument(k, v, r ? `a number ${rangeText(r)}` : 'a number', leaveOut));
      out[k] = n;
    }
  }
  return out;
}
type Tool = { name: string; inputSchema?: Schema };

/** The arguments a call sent that the tool's schema doesn't have, in the order sent. */
export function unknownArguments(schema: Schema | undefined, args: Args): string[] {
  const props = schema?.properties ?? {};
  return Object.keys(args).filter(k => !(k in props));
}

/** Whether an agency argument holds a name: present and not blank. */
const blank = (v: unknown): boolean => v == null || (typeof v === 'string' && v.trim() === '');

/**
 * #1709 (CIV-5506): arguments that conflict, or that another makes meaningless, are named in the answer with what was used,
 * never dropped silently. Each: the tools it applies to (all when left out), when it applies, and the line the answer carries.
 */
const given = (v: unknown) => v != null && !(typeof v === 'string' && v.trim() === '');
const isNow = (v: unknown) => typeof v === 'string' && v.trim().toLowerCase() === 'now';
/** What `near` leaves unused; its Live and History lists do give include_parts (CIV-5488). */
const nearUnused = (a: Args) => ['query', 'region', 'country', ...(a.live === true || a.history === true ? [] : ['include_parts'])].filter(k => given(a[k]));
export const ARGUMENT_CONFLICTS: ReadonlyArray<{ tools?: readonly string[]; when: (a: Args) => boolean; note: (a: Args) => string }> = [
  { when: a => (isNow(a.period) || isNow(a.from_time)) && given(a.day), note: a => MCP_ANSWER_NOTES.conflictNowDay(String(a.day)) },
  { when: a => isNow(a.from_time) && given(a.to_time), note: () => MCP_ANSWER_NOTES.conflictIgnored(['to_time'], 'from_time "now" reads the hour from now') },
  { tools: ['rank_agencies'], when: a => given(a.similar_to) && (given(a.min_routes) || given(a.max_routes)), note: a => MCP_ANSWER_NOTES.conflictIgnored(['min_routes', 'max_routes'].filter(k => given(a[k])), 'similar_to sets the size range from that agency') },
  { tools: ['list_agencies'], when: a => given(a.near) && nearUnused(a).length > 0, note: a => MCP_ANSWER_NOTES.conflictIgnored(nearUnused(a), 'near lists the agencies near that place') },
  { tools: ['list_agencies'], when: a => given(a.km) && !given(a.near), note: () => MCP_ANSWER_NOTES.kmWithoutNear },
  { tools: ['frequent_coverage'], when: a => given(a.city) && given(a.country), note: () => MCP_ANSWER_NOTES.conflictIgnored(['country'], 'a city is read with its own country') },
  { tools: ['on_demand_zones'], when: a => given(a.metres) && !given(a.place), note: () => MCP_ANSWER_NOTES.conflictIgnored(['metres'], 'metres counts only from a place') },
  { tools: ['routes_near'], when: a => isNow(a.when) && (given(a.period) || given(a.day)), note: a => MCP_ANSWER_NOTES.conflictIgnored(['period', 'day'].filter(k => given(a[k])), 'when "now" reads the part of the day now falls in') },
  { tools: ['schedule_changes'], when: a => given(a.route) && (given(a.limit) || given(a.offset)), note: a => MCP_ANSWER_NOTES.conflictIgnored(['limit', 'offset'].filter(k => given(a[k])), 'one route is answered whole') },
];

/** The conflict lines one call's arguments carry (#1709). */
export function argumentConflicts(tool: string, args: Args): string[] {
  return ARGUMENT_CONFLICTS.filter(c => (!c.tools || c.tools.includes(tool)) && c.when(args)).map(c => c.note(args));
}

export function withArgumentChecks<T extends Record<string, (args: Args) => unknown | Promise<unknown>>>(handlers: T, tools: readonly Tool[]): T {
  const schemas = new Map(tools.map(t => [t.name, t.inputSchema]));
  return Object.fromEntries(Object.entries(handlers).map(([name, h]) => [name, async (args: Args) => {
    const schema = schemas.get(name);
    let given = args ?? {};
    if (schema?.properties && 'agency' in schema.properties && blank(given.agency)) {
      if (schema.required?.includes('agency')) throw inputError(MCP_ANSWER_NOTES.giveAgency);
      const { agency: _, ...rest } = given; given = rest;
    }
    given = checkedValues(name, schema, given);
    const out = await h(given);
    const ignored = schema ? unknownArguments(schema, given) : [];
    const conflicts = argumentConflicts(name, given);
    if ((!ignored.length && !conflicts.length) || !out || typeof out !== 'object' || Array.isArray(out)) return out;
    return { ...out, ...(ignored.length ? { ignoredArguments: ignored, ignoredArgumentsNote: MCP_ANSWER_NOTES.ignoredArguments(ignored) } : {}), ...(conflicts.length ? { argumentConflicts: conflicts } : {}) };
  }])) as T;
}
