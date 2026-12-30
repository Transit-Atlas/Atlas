/** CIV-7398, study branch only, never merged: follows the runs a compare lost (LIVE_STUDY_TARGETS) through the stop-time code. Clock times, metres and counts; no names or ids. */
import { appendFileSync, existsSync, readFileSync } from 'node:fs';
import { START_RULE, runStopTimes } from '../../../shared/stopTimes';

export interface Target { date: string; tripId: string; vehicleId: string | null; at: number; stop: string; kind: string }
const FILE = process.env.LIVE_STUDY_TARGETS;
const targets: Target[] = FILE && existsSync(FILE) ? JSON.parse(readFileSync(FILE, 'utf8')) as Target[] : [];
const clock = (t: number) => new Date(t * 1000).toLocaleTimeString('en-CA', { hour12: false });

/* eslint-disable @typescript-eslint/no-explicit-any */
export function studyTrace(r: { date: string; rawTripId: string; vehicleId: string; run: any[]; projected: any[]; pattern: any; times: { stopId: string; dep: number }[]; deps: { stopId: string; t: number }[]; base: number }) {
  for (const [i, x] of targets.entries()) {
    if (x.tripId !== r.rawTripId || x.vehicleId !== r.vehicleId || r.run[0].t > x.at + 1800 || r.run.at(-1).t < x.at - 1800) continue;
    const out: string[] = [], say = (l: string) => out.push(`case ${i + 1} (${x.kind}, ${x.date}): ${l}`);
    START_RULE.on = false; const before = runStopTimes(r.projected, r.pattern).departures.flat(); START_RULE.on = true;
    const own = r.pattern.stops.findIndex((s: any) => s.stopId === x.stop), sched = r.times.findIndex(s => s.stopId === x.stop);
    say(`run read on ${r.date}, ${clock(r.run[0].t)} to ${clock(r.run.at(-1).t)}, ${r.run.length} reports; its line has ${r.pattern.stops.length} stops over ${Math.round(r.pattern.shape.total)} m; its timetable trip has ${r.times.length} stops from ${r.times[0] ? clock(r.base + r.times[0].dep) : '-'}`);
    say(`the lost stop, saved at ${clock(x.at)}: ${own < 0 ? 'NOT on its line' : `number ${own + 1} on its line at ${Math.round(r.pattern.stops[own].along)} m`}; ${sched < 0 ? 'NOT in its timetable trip' : `number ${sched + 1} in its timetable trip, due ${clock(r.base + r.times[sched].dep)}`}`);
    const has = (d: { stopId: string; t: number }[]) => { const h = d.filter(s => s.stopId === x.stop); return h.length ? h.map(s => clock(s.t)).join(' and ') : 'none'; };
    say(`times with the start rule off: ${before.length} stops, this one ${has(before)}; with it on: ${r.deps.length} stops, this one ${has(r.deps)}`);
    const at = own < 0 ? null : r.pattern.stops[own].along;
    const near = r.projected.map((p: any) => ({ t: p.t, along: p.along, perp: p.perpM })).filter(p => Math.abs(p.t - x.at) <= 600);
    say(`reports within 10 min of it (clock, metres ${at == null ? 'along the line' : 'past the stop'}, metres off the line): ${near.slice(0, 40).map(p => `${clock(p.t)} ${Math.round(p.along - (at ?? 0))} ${Math.round(p.perp)}`).join('; ')}`);
    const last = r.projected.at(-1) as any;
    say(`furthest along it was seen: ${Math.round(Math.max(...r.projected.map((p: any) => p.along)))} m; last report ${last ? Math.round(last.along) : '-'} m, ${last ? Math.round(last.perpM) : '-'} m off the line`);
    appendFileSync(process.env.LIVE_STUDY_OUT!, `${out.join('\n')}\n`);
  }
}
