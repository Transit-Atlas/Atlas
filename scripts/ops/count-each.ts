#!/usr/bin/env npx tsx
/**
 * CIV-7308: countEach for a count in any language: runs one command for each agency, saving what it prints.
 *
 *   npx tsx scripts/ops/count-each.ts --items=<file, one a line, or a,b,c> [--jobs=4] [--name=count] -- python3 /tmp/civ-1/one.py {}
 *
 * {} is the agency. When every agency is done it prints what each one printed, in the list's order; until then it prints none of
 * it and ends with exit 75, so `count-each … > all.txt && python3 total.py all.txt` never adds up a part. A command that fails
 * stops the count and shows its errors; those done stay saved.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { assertKnownFlags } from '../../pipeline/cliFlags';
import { countEach } from './countEach';

const at = process.argv.indexOf('--');
const args = process.argv.slice(2, at < 0 ? undefined : at), command = at < 0 ? [] : process.argv.slice(at + 1);
assertKnownFlags(args, { '--items': 'value', '--jobs': 'value', '--name': 'value' });
const opt = (name: string) => args.find(a => a.startsWith(`${name}=`))?.slice(name.length + 1);
const list = opt('--items');
if (!list || !command.some(w => w.includes('{}'))) {
  console.error('Usage: count-each.ts --items=<file or a,b,c> [--jobs=N] [--name=x] -- <command with {} for the agency>');
  process.exit(2);
}
const items = (existsSync(list) ? readFileSync(list, 'utf8') : list).split(/[\s,]+/).filter(Boolean);
if (!items.length) { console.error(`count-each: nothing listed in ${list}`); process.exit(2); }

const run = (item: string) => new Promise<string>((ok, bad) => {
  const [program, ...words] = command.map(w => w.replaceAll('{}', item));
  const child = spawn(program, words, { stdio: ['ignore', 'pipe', 'inherit'] });
  const said: Buffer[] = [];
  child.stdout.on('data', (d: Buffer) => said.push(d));
  child.on('error', bad);
  child.on('close', (code, signal) => (code === 0 ? ok(Buffer.concat(said).toString()) : bad(new Error(`its command ended with ${signal ?? `exit ${code}`}`))));
});
const all = await countEach(items, run, { name: opt('--name'), jobs: Number(opt('--jobs') ?? 1) });
for (const text of all.values()) process.stdout.write(text);
