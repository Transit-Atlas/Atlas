/**
 * CIV-6063: the weekly refresh's safety stop, set in config/refresh-safety-stop.json and checked in, so it holds with
 * nobody at a keyboard. `mode` is one of:
 *   off      the refresh runs as usual.
 *   hold     the agencies in `hold` keep their current schedule; everyone else refreshes.
 *   dry-run  every refresh that would write runs no-write instead: read-only keys, nothing published.
 * It covers each write run of refresh-feeds.yml through `until`: Monday's, and the ones the daily feed check starts, which
 * would otherwise refresh a held agency the same day. After `until` it does nothing and says so.
 * A hold can't outlast the schedule it keeps: an agency whose current schedule has ended is refreshed, and one that ends
 * by `until` is named in the run's summary. A dry run keeps everyone's, so it names every agency whose schedule ends by then.
 *
 * Run by node itself before any install (refresh-feeds.yml), so it imports only what needs no package, by its .ts name:
 *   node pipeline/refreshSafetyStop.ts      prints the plan; writes mode= to $GITHUB_OUTPUT and the plan to the summary
 *   node pipeline/refreshSafetyStop.ts --warn-rebuild      the release rebuild's warning while the stop is on
 * REQUESTED_MODE is the run's own mode; SAFETY_STOP_REHEARSE (hold or dry-run) tries a setting in a no-write run.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { agencyShowsPublicly, type ShowsSetting } from '../shared/agencyShows.ts';
import { publicLines, publicNames } from './publicLogNames.ts';

const MODES = ['off', 'hold', 'dry-run'] as const;
export type SafetyStopMode = typeof MODES[number];
export interface SafetyStop { mode: SafetyStopMode; until: string; why: string; hold: string[] }
/** An agency as the stop sees it: its current schedule's last day (YYYYMMDD), if the feed gives one, and whether it is off the public site. */
export interface StopAgency { slug: string; ends: string | null; hidden?: boolean }

const compact = (day: string) => day.replaceAll('-', '');
export const torontoDay = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);

/** The checked-in setting. Anything malformed throws, so a typo stops the refresh instead of switching the stop off. */
export function parseSafetyStop(text: string, isAgency: (slug: string) => boolean): SafetyStop {
  const s = JSON.parse(text) as SafetyStop;
  if (!MODES.includes(s.mode)) throw new Error(`refresh-safety-stop.json: mode must be ${MODES.join(', ')} (it is ${JSON.stringify(s.mode)})`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.until ?? '')) throw new Error('refresh-safety-stop.json: until must be a date like 2027-01-03');
  if (!Array.isArray(s.hold)) throw new Error('refresh-safety-stop.json: hold must be a list of agency slugs');
  if (s.mode === 'hold' && s.hold.length === 0) throw new Error('refresh-safety-stop.json: mode is hold but no agency is listed');
  const unknown = s.hold.filter(slug => !isAgency(slug));
  if (unknown.length) throw new Error(`refresh-safety-stop.json: not Atlas agencies: ${unknown.join(', ')}`);
  return s;
}

/** The mode in force today: the rehearsed one, or the setting until its last day. */
export function modeInForce(stop: SafetyStop, today: string, rehearse = ''): SafetyStopMode {
  if (rehearse) {
    if (rehearse !== 'hold' && rehearse !== 'dry-run') throw new Error(`SAFETY_STOP_REHEARSE must be hold or dry-run (it is ${rehearse})`);
    return rehearse;
  }
  return today <= stop.until ? stop.mode : 'off';
}

/** Splits the named agencies: held, ended (schedule already over, so refreshed) and, of the held, those ending by `until`. */
export function heldAgencies(stop: SafetyStop, agencies: StopAgency[], today: string): { held: string[]; ended: StopAgency[]; ending: StopAgency[] } {
  const named = agencies.filter(a => stop.hold.includes(a.slug));
  const ended = named.filter(a => a.ends != null && a.ends < compact(today));
  const kept = named.filter(a => !ended.includes(a));
  return { held: kept.map(a => a.slug), ended, ending: kept.filter(a => a.ends != null && a.ends <= compact(stop.until)) };
}

/** Reads the setting and every agency's current end date from the checkout. */
export function loadSafetyStop(root = process.cwd()): { stop: SafetyStop; agencies: StopAgency[] } {
  const config = (slug: string) => resolve(root, 'config/agencies', `${slug}.json`);
  const stop = parseSafetyStop(readFileSync(resolve(root, 'config/refresh-safety-stop.json'), 'utf8'), slug => /^[a-z0-9-]+$/.test(slug) && existsSync(config(slug)));
  return {
    stop,
    agencies: readdirSync(resolve(root, 'config/agencies')).filter(f => /^[a-z0-9-]+\.json$/.test(f)).sort().map(f => {
      const c = JSON.parse(readFileSync(resolve(root, 'config/agencies', f), 'utf8')) as { lastFeedExpiry?: string | null; noFeedEnd?: boolean; shows?: ShowsSetting };
      const slug = f.slice(0, -'.json'.length);
      return { slug, ends: c.noFeedEnd ? null : c.lastFeedExpiry ?? null, ...(agencyShowsPublicly({ slug, shows: c.shows }) ? {} : { hidden: true }) };
    }),
  };
}

/** What refresh.ts does: the slugs to skip. A dry-run stop refuses a run that could write. */
export function slugsToHold(today = torontoDay(), env: NodeJS.ProcessEnv = process.env, root?: string): Set<string> {
  const { stop, agencies } = loadSafetyStop(root);
  const noWrite = env.ATLAS_NO_WRITE === '1';
  const mode = modeInForce(stop, today, noWrite ? env.SAFETY_STOP_REHEARSE : '');
  if (mode === 'dry-run' && !noWrite) throw new Error(`The refresh safety stop is set to dry-run until ${stop.until} (config/refresh-safety-stop.json): only a no-write run may go ahead.`);
  return new Set(mode === 'hold' ? heldAgencies(stop, agencies, today).held : []);
}

/** The run's mode and what its summary says; the summary is public, so a hidden agency is only counted there (CIV-7853). `requested` is the mode the run would have without the stop. */
export function planRun(stop: SafetyStop, agencies: StopAgency[], today: string, requested: string, rehearse = ''): { mode: string; summary: string } {
  if (rehearse && requested !== 'no-write') throw new Error('The safety stop can be rehearsed only in a no-write run.');
  const inForce = modeInForce(stop, today, rehearse);
  const how = rehearse ? ` (rehearsed here; the setting itself is ${stop.mode})` : '';
  const date = (ends: string | null) => ends ? `${ends.slice(0, 4)}-${ends.slice(4, 6)}-${ends.slice(6)}` : 'no end date';
  const list = (rows: StopAgency[]) => publicLines(rows, a => !a.hidden, a => `- ${a.slug}: ${date(a.ends)}`).join('\n');
  const hidden = new Set(agencies.filter(a => a.hidden).map(a => a.slug));
  if (inForce === 'off') {
    const lapsed = stop.mode !== 'off' ? `Its setting (${stop.mode}) ended ${stop.until}, so it no longer applies.` : 'Every agency refreshes as usual.';
    return { mode: requested, summary: `### Refresh safety stop: off\n\n${lapsed}\n` };
  }
  const dry = inForce === 'dry-run';
  const { held, ended, ending } = heldAgencies(dry ? { ...stop, hold: agencies.map(a => a.slug) } : stop, agencies, today);
  const parts = dry
    ? [`### Refresh safety stop: dry run${how}`, `Nothing is published: read-only keys, through ${stop.until}. ${stop.why}`]
    : [`### Refresh safety stop: ${held.length} agencies held${how}`, `They keep their current schedule through ${stop.until}; every other agency refreshes. ${stop.why}`, `Held: ${publicNames(held, slug => !hidden.has(slug))}`];
  ending.sort((a, b) => a.ends!.localeCompare(b.ends!));
  parts.push(ending.length
    ? `**${ending.length} of these schedules end on or before ${stop.until}; the stop can't keep them past that:**\n\n${list(ending)}`
    : `None of these schedules ends by ${stop.until}.`);
  if (!dry && ended.length) parts.push(`**Refreshed, not held, because the schedule has already ended:**\n\n${list(ended)}`);
  return { mode: inForce === 'dry-run' && requested === 'write' ? 'no-write' : requested, summary: `${parts.join('\n\n')}\n` };
}

/** The release rebuild's warning while the stop is on, or null. The stop doesn't hold a rebuild back. */
export function rebuildWarning(stop: SafetyStop, today: string): string | null {
  const mode = modeInForce(stop, today);
  if (mode === 'off') return null;
  return `The refresh safety stop is on (${mode}) through ${stop.until}, and this rebuild ignores it: it reads every agency's week from today's date. ${stop.why}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { stop, agencies } = loadSafetyStop();
  if (process.argv.includes('--warn-rebuild')) {
    const warning = rebuildWarning(stop, torontoDay());
    if (warning) {
      console.log(`::warning title=Refresh safety stop is on::${warning}`);
      if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `**Warning:** ${warning}\n`);
    } else console.log('The refresh safety stop is off.');
    process.exit(0);
  }
  const plan = planRun(stop, agencies, torontoDay(), process.env.REQUESTED_MODE ?? '', process.env.SAFETY_STOP_REHEARSE ?? '');
  console.log(plan.summary);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, plan.summary);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `mode=${plan.mode}\n`);
}
