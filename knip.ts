/**
 * CIV-6112: knip's entry points. pipeline/, scripts/ and mcp/ used to be listed whole as entry points, so a file there that
 * nothing imports or runs (pipeline/storage.ts, 212 lines) was never reported. Now a file there is an entry point only when
 * something runs it: it has no exports (a script), it checks it is the file being run (process.argv[1], import.meta.url),
 * or package.json, a workflow, a shell script, a hook or a wrangler/tool config names its path. Every other file there is
 * a library, kept only while something imports it. Tests are entry points through knip's vitest plugin.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const ls = (...patterns: string[]) => execFileSync('git', ['ls-files', '--', ...patterns], { encoding: 'utf8' }).split('\n').filter(Boolean);
const read = (file: string) => { try { return readFileSync(file, 'utf8'); } catch { return ''; } };

/** Every place that runs a file by its path. */
const RUNNERS = ls('package.json', '.github/**', '*.sh', '**/*.sh', '**/wrangler*', '*.config.*', '.githooks/**', 'vercel.json').map(read).join('\n');
const SCRIPT_GUARD = /process\.argv\[1\]|import\.meta\.url\s*===|import\.meta\.main|require\.main\s*===/;

/** A pipeline/, scripts/ or mcp/ file something runs directly. */
export function isRunEntry(file: string, text: string, runners: string): boolean {
  if (!/^\s*export\s(?!\{\s*\};)/m.test(text)) return true; // `export {};` only makes a script a module
  if (SCRIPT_GUARD.test(text)) return true;
  // A workflow may name it from its own folder (as coverage-grid.yml did with './src/population.mjs'): its last two parts count.
  const tail = file.split('/').slice(-2).join('/');
  return runners.includes(file) || runners.includes(file.replace(/\.(ts|mts|mjs|js|cjs)$/, '')) || runners.includes(`./${tail}`);
}

const runEntries = ls('pipeline', 'scripts', 'mcp')
  .filter(f => /\.(ts|mts|mjs|js|cjs)$/.test(f) && !/\.d\.ts$|\.test\.|__tests__\//.test(f))
  .filter(f => isRunEntry(f, read(f), RUNNERS));

export default {
  entry: [
    'src/prerender.tsx',
    'api/**/*.ts',
    'local-api/**/*.ts',
    'workers/**/*.ts',
    ...runEntries,
    'src/content/devPlaceholder.tsx',
    'src/components/research/ResearchHeader.tsx',
  ],
  project: [
    'src/**/*.{ts,tsx}',
    'shared/**/*.ts',
    'api/**/*.ts',
    'local-api/**/*.ts',
    'workers/**/*.ts',
    'mcp/**/*.{ts,mts,mjs}',
    'scripts/**/*.{ts,mts,mjs}',
    'pipeline/**/*.ts',
    'types/**/*.ts',
  ],
  ignoreExportsUsedInFile: true,
};
