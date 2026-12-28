/**
 * Delete search index files (atlas/search/) that no release still in R2 names (CIV-1056).
 *   npx tsx pipeline/prune-search-index.ts --list <file>                     (deletes nothing; writes each file that would go, with its size)
 *   npx tsx pipeline/prune-search-index.ts --list <file> --apply --only <list>   (deletes, but only files on a list a person or another chat has read)
 *
 * Runs in the cloud (search-files-cleanup.yml), one at a time with the data releases: a build skips a file that is already there, so one
 * deleted while it runs could be missing from its release. Ryan's yes to deleting them: CIV-7193, December 28, 2026.
 */
import './loadEnv.js';
import { readFileSync, writeFileSync } from 'node:fs';
import { r2DeleteKeys, r2Get, r2ListObjects, r2ListOneLevel } from './r2.js';
import { pruneSearchIndex } from './searchPrune.js';
import { assertKnownFlags } from './cliFlags.js';

const args = process.argv.slice(2), value = (flag: string) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
assertKnownFlags(args, { '--apply': 'flag', '--only': 'value', '--list': 'value' }); // CIV-3017: a mistyped flag must not turn into a real write
const apply = args.includes('--apply'), read = value('--only'), list = value('--list');
if (apply && !read) throw new Error('--apply needs --only <list>: the list of files that was read.');
const only = read ? new Set(readFileSync(read, 'utf8').split('\n').map(line => line.split('\t')[1]).filter(Boolean)) : undefined;
if (only && !only.size) throw new Error('The list that was read names no file.');
const plan = await pruneSearchIndex({ dryRun: !apply, only }, { getText: r2Get, listObjects: r2ListObjects, listLevel: r2ListOneLevel, deleteKeys: r2DeleteKeys });
if (list) writeFileSync(list, plan.delete.map(key => `${plan.sizeOf.get(key) ?? 0}\t${key}\n`).join(''));
