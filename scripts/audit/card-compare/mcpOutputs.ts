/**
 * CIV-6984: what the Studio MCP answers for a few agencies, worked out by THIS checkout's code: the split release files are
 * built from the downloaded route files, then the tools are called in-process, as mcp/gate/gate.ts does.
 */
import { spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { inProcessTools } from '../../../mcp/inProcessTools';
import { mcpAnswerLines } from '../../../shared/mcpAnswerLines';
import { splitPaths, type SplitStop } from '../../../shared/mcpSplitStore';
import { mayRedistribute } from '../../../shared/rules/redistribution';
import { DAY_TYPES } from '../../../shared/rules/days';
import { PUBLIC_TIER_MAXES } from '../../../shared/rules/frequency';
import { LIST_PAGE_MAX } from '../../../shared/rules/limits';
import { PERIOD_KEYS } from '../../../shared/rules/periods';
import type { Line } from './diffOutputs';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const LIVE_BASE = 'https://live.card-compare.invalid';
type Feature = { properties?: { routeId?: string; routeShortName?: string | null; day?: string; stopOrder?: string[]; stopId?: string } | null };

/** A first, middle and last stop of each route's longest pattern, per day: where stop_frequency is asked. */
export function sampleStops(features: readonly Feature[]): Map<string, { route: string; stops: string[] }> {
  const longest = new Map<string, { route: string; order: string[] }>();
  for (const { properties: p } of features) {
    if (!p?.routeId || p.stopId != null || !p.stopOrder?.length) continue;
    const key = `${p.routeId}|${p.day ?? 'Weekday'}`;
    const had = longest.get(key);
    if (!had || p.stopOrder.length > had.order.length) longest.set(key, { route: String(p.routeShortName || p.routeId), order: p.stopOrder });
  }
  return new Map([...longest].map(([key, { route, order }]) => [key, { route, stops: [...new Set([order[0], order[Math.floor(order.length / 2)], order.at(-1)!])] }]));
}

/** The hours route_standards is asked for: they cut the first and last part of the day, which it reads at each direction's stop. */
const STANDARDS_SPAN = { every: 30, from_time: '07:00', to_time: '22:30' };

/** `dataDir` holds <slug>.json and <slug>-timetable.json; `work` is scratch, emptied first. */
export async function mcpOutputs(slugs: readonly string[], dataDir: string, work: string): Promise<Map<string, Line[]>> {
  const served = slugs.filter(s => mayRedistribute(s, 'public'));
  const out = new Map<string, Line[]>(slugs.map(s => [s, []]));
  if (!served.length) return out;
  rmSync(work, { recursive: true, force: true });
  const root = join(work, 'root'), split = join(work, 'split');
  for (const d of [join(root, 'public/data'), join(work, 'no-feeds'), join(work, 'no-live')]) mkdirSync(d, { recursive: true });
  const catalog = JSON.parse(readFileSync(join(dataDir, 'catalog-public.json'), 'utf8')) as { agencies: Array<{ slug: string }> };
  writeFileSync(join(root, 'public/data/catalog-public.json'), JSON.stringify({ ...catalog, agencies: catalog.agencies.filter(a => served.includes(a.slug)) }));
  symlinkSync(join(ROOT, 'config'), join(root, 'config'));
  writeFileSync(join(work, 'history-config.json'), '[]');
  const env = { ...process.env, ATLAS_ROOT: root, ATLAS_MCP_DATA_DIR: dataDir, ATLAS_MCP_HISTORY_FILE: join(work, 'history-config.json'), ATLAS_MCP_FEEDS_DIR: join(work, 'no-feeds') };
  const run = spawnSync(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'mcp/splitRelease.ts'), split, ...served], { env, stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  if (run.status !== 0) throw new Error(`mcp/splitRelease.ts failed (exit ${run.status}):\n${run.stderr.slice(-2000)}`);
  await (await import('../../../mcp/packFolder')).packFolder(split);

  process.env.ATLAS_MCP_LIVE_BASE = LIVE_BASE;
  process.env.LIVE_SEGMENTS_DIR = process.env.ATLAS_MCP_NOW_DIR = join(work, 'no-live');
  const { data, runTool, handlers } = await inProcessTools(split);

  for (const slug of served) {
    const lines = out.get(slug)!;
    const call = async (tool: string, args: Record<string, unknown>) => {
      let text: string;
      try {
        const result = await runTool(handlers[tool], args);
        text = mcpAnswerLines(result.text);
        // A refusal the tool words itself is an answer and is compared; a crash is not.
        if (!result.ok && /TypeError|ReferenceError|is not a function|Cannot read/.test(text)) text = `ERROR ${text.slice(0, 300)}`;
      } catch (e) { text = `ERROR ${String((e as Error).message).slice(0, 200)}`; }
      lines.push(['mcp', `${tool}|${JSON.stringify(args)}`, text]);
    };
    const stopNames = new Map((JSON.parse(readFileSync(join(split, splitPaths.stops(slug)), 'utf8')) as SplitStop[]).map(([id, name]) => [id, name]));
    const features = (JSON.parse(readFileSync(join(dataDir, `${slug}.json`), 'utf8')) as { features: Feature[] }).features;
    // Route names come from the file, not from either side's route list, so both sides are asked the same questions.
    const routes = new Set(features.flatMap(f => (f.properties?.routeId && f.properties.stopId == null ? [`${f.properties.routeShortName || f.properties.routeId}|${f.properties.day ?? 'Weekday'}`] : [])));
    for (const key of [...routes].sort()) {
      const [route, day] = key.split('|');
      await call('route_frequency', { agency: slug, route, day, stops: true });
    }
    for (const [key, { route, stops }] of sampleStops(features)) {
      const day = key.split('|')[1];
      for (const stop_id of stops) await call('stop_frequency', { agency: slug, stop_id, route, day });
      // CIV-6986: combined_frequency takes stops by name, and reads each route's card there.
      const [from_stop, to_stop] = stops.slice(0, 2).map(id => stopNames.get(id));
      if (from_stop && to_stop && from_stop !== to_stop) await call('combined_frequency', { agency: slug, from_stop, to_stop, day });
    }
    for (const day of DAY_TYPES) {
      // CIV-6986: every route's figures, passing or failing, a page at a time.
      const onDay = [...routes].filter(key => key.endsWith(`|${day}`)).length;
      for (const list of ['failing', 'passing']) for (let offset = 0; offset < onDay; offset += LIST_PAGE_MAX) await call('route_standards', { agency: slug, day, ...STANDARDS_SPAN, list, limit: LIST_PAGE_MAX, offset });
      for (const period of PERIOD_KEYS) for (const every of PUBLIC_TIER_MAXES) await call('routes_at_frequency', { agency: slug, period, every, day });
      await call('routes_by_hours', { agency: slug, day });
    }
    data.forget(slug);
  }
  return out;
}
