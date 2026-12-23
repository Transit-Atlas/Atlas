#!/usr/bin/env npx tsx
/**
 * CIV-6984: proves card-compare catches a wrong answer in every kind of output. For each kind it plants one small fault in
 * a disposable checkout's code, compares that checkout with an untouched one, and expects that kind to differ; the file is
 * put back after each. A plant whose line has moved fails by name: point it at the new line.
 *
 *   git worktree add --detach ../plant-base HEAD && git worktree add --detach ../plant-copy HEAD
 *   ../_tools/run-heavy.sh npx tsx scripts/audit/card-compare-plant.ts --base-src=../plant-base --plant-src=../plant-copy --agencies=barrie,ripta
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { KINDS, type Kind } from './card-compare/diffOutputs';

const ROOT = resolve(import.meta.dirname, '..', '..');
export const PLANTS: Record<Kind, { file: string; find: string; put: string }> = {
  'card rows': { file: 'shared/routeCardRowHelpers.ts', find: 'return value.headwayLabel ?? headwayAbout(value.headway);', put: 'return value.headwayLabel ?? headwayAbout(value.headway + 1);' },
  'shared line': { file: 'shared/routeCardRowHelpers.ts', find: ': { headway: shared.headway, headwayLabel:', put: ': { headway: shared.headway + 1, headwayLabel:' },
  'hovered hours': { file: 'shared/routeCardHoverRows.ts', find: 'reads(hour) ? row.display(hour) :', put: 'reads(hour) ? atRest :' },
  'list text': { file: 'shared/effectiveHeadway.ts', find: 'return display.edgeText ?? routeListHeadwayText(display.headway,', put: 'return display.edgeText ?? routeListHeadwayText(display.headway + 1,' },
  'dot colours': { file: 'shared/colors.ts', find: "return tierColorAt(h, mode) ?? getTierColor('infrequent', mode);", put: "return tierColorAt(h === 30 ? 31 : h, mode) ?? getTierColor('infrequent', mode);" },
  'hide occasional': { file: 'shared/irregularRoutes.ts', find: 'return isIrregularService(properties) || properties.routeHasIrregularDirection === true;', put: "return isIrregularService(properties) || properties.routeHasIrregularDirection === true || properties.serviceClass === 'time-limited';" },
  'frequency filter': { file: 'shared/routeHeadwayFilter.ts', find: 'return evaluate(buildTileHeadwayFilterClause(period, maxHeadway, trunk),', put: 'return evaluate(buildTileHeadwayFilterClause(period, maxHeadway - 1, trunk),' },
  'stop cards': { file: 'shared/stopRowText.ts', find: 'return { limited, label: limited ?', put: "return { limited: !limited, label: limited ?" },
  mcp: { file: 'mcp/tools.ts', find: 'runsAllNight: allNight,', put: 'runsAllNight: !allNight,' },
};

const args = process.argv.slice(2);
const opt = (name: string) => args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1);
const base = opt('--base-src'), plant = opt('--plant-src'), agencies = opt('--agencies');
if (!base || !plant || !agencies) throw new Error('--base-src=, --plant-src= and --agencies= are required.');
if (resolve(plant) === ROOT) throw new Error('--plant-src must be a disposable checkout: its files are edited.');
const only = opt('--kinds')?.split(',');

const missed: string[] = [];
for (const kind of KINDS.filter(k => !only || only.includes(k))) {
  const { file, find, put } = PLANTS[kind];
  const path = join(resolve(plant), file);
  const before = readFileSync(path, 'utf8');
  if (before.split(find).length !== 2) { missed.push(`${kind}: the line to plant in ${file} is not there once`); continue; }
  const out = join(ROOT, 'tmp/card-compare/plant', kind.replace(/ /g, '-'));
  try {
    writeFileSync(path, before.replace(find, () => put));
    spawnSync(process.execPath, [join(ROOT, 'node_modules/tsx/dist/cli.mjs'), join(ROOT, 'scripts/audit/card-compare.ts'), `--base-src=${resolve(base)}`, `--change-src=${resolve(plant)}`, `--agencies=${agencies}`, `--kinds=${kind}`, `--out=${out}`], { cwd: ROOT, stdio: 'ignore' });
    const tally = JSON.parse(readFileSync(join(out, 'tally.json'), 'utf8')) as { compared: Record<string, number>; changed: Record<string, number>; errors: number };
    const caught = tally.changed[kind] ?? 0;
    console.log(`${kind}: ${caught} of ${tally.compared[kind] ?? 0} differ${tally.errors ? `, ${tally.errors} errors` : ''} ${caught ? 'CAUGHT' : 'MISSED'}`);
    if (!caught || tally.errors) missed.push(`${kind}: ${caught ? 'errors on a side' : 'not caught'}`);
  } finally { writeFileSync(path, before); }
}
console.log(missed.length ? `FAILED:\n${missed.join('\n')}` : 'Every planted fault was caught.');
process.exitCode = missed.length ? 1 : 0;
