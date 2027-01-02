import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { importGraph } from '../importGraph';

/** CIV-7840: what the cloud jobs load that names a public data address (data.transitatlas.fyi, or a bucket's own r2.dev one). */
const ROOT = resolve(import.meta.dirname, '../..');
const read = (file: string) => readFileSync(resolve(ROOT, file), 'utf8');
const ADDRESS = /R2_PUBLIC_URL\b|\bPUBLIC_DATA\b|\b(?:r2PublicUrl|getAgencyDataUrl|getAgencyArtifactUrls|livePmtilesUrl|publicBucketGetter)\(|data\.transitatlas\.fyi|\.r2\.dev\b/;
/** A workflow handing a step the address it runs with. The step's script is what may ask there, and is looked at itself. */
const HANDED_ON = /^R2_PUBLIC_URL: \$\{\{ secrets\.R2_PUBLIC_URL \}\}$/;

/** How many of a file's lines name a public address, leaving out comments, imports and a workflow handing it on. */
export function namingLines(file: string, text = read(file)): number {
  const comment = /\.(?:ya?ml|sh)$/.test(file) ? /^#/ : /^(?:\*|\/\*|\/\/|import\b(?!\())/;
  return text.split('\n').map(line => line.trim()).filter(line => !comment.test(line) && !HANDED_ON.test(line) && ADDRESS.test(line)).length;
}

/** Every workflow file, and every script they run: named in a step, through an npm script or another script, or imported by one. */
export function cloudFiles(): string[] {
  const tracked = new Set(execFileSync('git', ['ls-files'], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1e8 }).split('\n'));
  const npm = (JSON.parse(read('package.json')) as { scripts: Record<string, string> }).scripts;
  const isCode = (file: string) => /\.(?:tsx?|mts|m?js|sh)$/.test(file) && tracked.has(file) && !/__tests__|\.test\.|\.d\.ts$/.test(file);
  const namedIn = (text: string, seen = new Set<string>()): string[] => [
    ...[...text.matchAll(/[\w@./-]+\.(?:tsx?|mts|m?js|sh)\b/g)].map(m => m[0].replace(/^\.\//, '')).filter(isCode),
    ...[...text.matchAll(/npm run (?:-s |--silent )*([\w:-]+)/g)].flatMap(m => [`pre${m[1]}`, m[1], `post${m[1]}`])
      .filter(name => npm[name] && !seen.has(name)).flatMap(name => namedIn(npm[name], seen.add(name))),
  ];
  const workflows = [...tracked].filter(f => /^\.github\/.*\.ya?ml$/.test(f));
  const found = new Set<string>();
  let next = workflows.flatMap(f => namedIn(read(f).replace(/^\s*#.*$/gm, '')));
  while (next.length) {
    const loaded = importGraph(ROOT, next, { types: false }).filter(f => isCode(f) && !found.has(f));
    for (const f of loaded) found.add(f);
    // A script that starts another names it in its own text.
    next = loaded.filter(f => f.endsWith('.sh') || /\b(?:spawn|exec|fork)\w*\(/.test(read(f))).flatMap(f => namedIn(read(f).replace(/^\s*(?:#|\/\/|\*|\/\*).*$/gm, ''))).filter(f => !found.has(f));
  }
  return [...workflows, ...found].sort();
}
