/**
 * CIV-1685: bus-count targets per pattern (CIV-4267, split out of vehiclePatterns.ts): the recovery rule, a pattern's
 * cycle and buses needed, and the target counts across a period's patterns and trunks. Moved with no change.
 */
import type { Pattern, Trunk } from './vehiclePatterns.js';
import { vehiclesForHeadway } from './vehiclesNeeded.js';
import { totalDepartures } from '../shared/combinedService.js';

/** How layover is counted in the cycle: the schedule's own, a share of running time, or fixed minutes per leg. */
export type Recovery = { kind: 'schedule' } | { kind: 'percent'; value: number } | { kind: 'minutes'; value: number };

export function parseRecovery(text: string | undefined): Recovery {
  if (text == null || text === 'schedule') return { kind: 'schedule' };
  const m = /^(\d+(?:\.\d+)?)(%|min)?$/.exec(text.trim());
  if (!m) throw new Error('--recovery must be "schedule", a percent of running time (10%) or minutes per leg (8 or 8min)');
  return m[2] === '%' ? { kind: 'percent', value: Number(m[1]) } : { kind: 'minutes', value: Number(m[1]) };
}

/** Recovery minutes for a pattern's round trip under a rule; null when the schedule's layover is unknown. */
export function recoveryMin(p: Pattern, rule: Recovery): number | null {
  if (rule.kind === 'percent') return (p.runningMin * rule.value) / 100;
  if (rule.kind === 'minutes') return rule.value * p.legs.length;
  return p.layoverMin;
}

/** Cycle under a recovery rule; with no schedule layover the running time alone (a floor). */
export function cycleMin(p: Pattern, rule: Recovery): number {
  return p.runningMin + (recoveryMin(p, rule) ?? 0);
}

/**
 * Buses the pattern needs at the schedule's own frequency on each leg: the sum over legs of
 * (running + recovery) x departures per minute. Equal to cycle / headway when both legs run equally
 * often; lower when one leg runs less often because other routes' buses cover some return trips
 * (Kingston 501/502: every 15 one way, every 30 back).
 */
export function needVehicles(p: Pattern, rule: Recovery): number {
  return p.legs.reduce((sum, l) => {
    const recovery = rule.kind === 'percent' ? (l.runningMin * rule.value) / 100 : rule.kind === 'minutes' ? rule.value : l.layoverMin ?? 0;
    return sum + (l.runningMin + recovery) * l.ratePerMin;
  }, 0);
}

/** Legs that run at different frequencies (more than 25% apart). */
/** A leg slower than this share of the fastest leg's rate makes the pattern uneven (its own rule, CIV-3743). */
const UNEVEN_LEG_RATE_SHARE = 0.75;

export function unevenLegs(p: Pattern): boolean {
  const rates = p.legs.map(l => l.ratePerMin);
  return rates.length > 1 && Math.min(...rates) < UNEVEN_LEG_RATE_SHARE * Math.max(...rates);
}

export interface TargetOptions {
  /** Minutes between buses the planner wants. */
  headwayMin: number;
  /** 'trunk': the headway is on the shared middle (branches split it); 'branch': each branch gets it. */
  appliesTo: 'trunk' | 'branch';
  /** How trunk service is shared out among branches: each branch's current share of trips, or evenly. */
  branchSplit: 'current' | 'even';
  /** Headway for short-turn patterns; null keeps their current headway. */
  shortTurnHeadwayMin: number | null;
  recovery: Recovery;
}

export interface PatternTarget {
  id: string;
  headwayMin: number | null;
  vehicles: number | null;
  /** How the headway was chosen, in plain words. */
  basis: string;
}

/**
 * Buses per pattern at a target headway. Partial patterns (pull-outs, one-offs) get none.
 * Trunk mode: the branches together run every `headwayMin` on the shared middle, each at
 * headwayMin / share (share per `branchSplit`). A route with one full pattern runs it at headwayMin.
 */
export function targetVehicles(patterns: readonly Pattern[], trunks: readonly Trunk[], opts: TargetOptions): PatternTarget[] {
  const out: PatternTarget[] = [];
  const trunkOf = (p: Pattern) => trunks.find(t => t.branches.includes(p.id));
  for (const p of patterns) {
    const cycle = cycleMin(p, opts.recovery);
    if (p.role === 'partial') { out.push({ id: p.id, headwayMin: null, vehicles: null, basis: 'partial trips, not planned' }); continue; }
    if (p.role === 'short turn') {
      const hw = opts.shortTurnHeadwayMin ?? p.headwayMin;
      out.push({ id: p.id, headwayMin: hw, vehicles: vehiclesForHeadway(cycle, hw), basis: opts.shortTurnHeadwayMin != null ? 'short-turn headway' : 'short turn kept at current headway' });
      continue;
    }
    const trunk = trunkOf(p);
    if (!trunk || opts.appliesTo === 'branch') {
      out.push({ id: p.id, headwayMin: opts.headwayMin, vehicles: vehiclesForHeadway(cycle, opts.headwayMin), basis: trunk ? 'target on each branch' : 'target on the route' });
      continue;
    }
    const branches = patterns.filter(q => trunk.branches.includes(q.id));
    const total = totalDepartures(branches.map(q => q.departures));
    const share = opts.branchSplit === 'even' ? 1 / branches.length : p.departures / total;
    const hw = opts.headwayMin / share;
    out.push({ id: p.id, headwayMin: hw, vehicles: vehiclesForHeadway(cycle, hw), basis: `target on shared middle, ${Math.round(share * 100)}% of trips (${opts.branchSplit} split)` });
  }
  return out;
}
