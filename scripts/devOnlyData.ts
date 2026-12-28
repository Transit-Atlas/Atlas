/**
 * CIV-7753: keeps big data files out of the scripts a visitor downloads. From about December 12 to 28, 2026, every page
 * loaded the whole agency page list (3.8 MB before zipping) that only the dev server reads: four pages kept an import of it, and
 * the build's "shared" script takes in whatever its small modules import, however big.
 *
 * The build fails if the agency page list is in any script or worker, or if one of our files over the limit is in a script every page loads.
 */
import type { Plugin } from 'vite';

const DEV_ONLY = /[\\/]shared[\\/]data[\\/]agency-pages\.json$/;
/** The most one of our files may add to a script every page loads, before zipping. The biggest on December 27, 2026 added about 82 KB. */
const MOST_BYTES = 150_000;

export interface BuiltScript { fileName: string; isEntry: boolean; /** The scripts it can't start without. */ imports: string[]; modules: Record<string, { renderedLength: number }> }

/** The scripts every page loads: the entry and all it can't start without. */
function everyPage(scripts: readonly BuiltScript[]): Set<string> {
  const byName = new Map(scripts.map(s => [s.fileName, s]));
  const loaded = new Set<string>();
  const add = (script: BuiltScript | undefined): void => {
    if (!script || loaded.has(script.fileName)) return;
    loaded.add(script.fileName);
    for (const name of script.imports) add(byName.get(name));
  };
  scripts.filter(s => s.isEntry).forEach(add);
  return loaded;
}

/** Why the built scripts can't ship, one line a file; empty when they can. */
export function dataThatMustNotShip(scripts: readonly BuiltScript[]): string[] {
  const always = everyPage(scripts);
  return scripts.flatMap(script => Object.entries(script.modules).flatMap(([id, { renderedLength }]) => {
    const file = id.split('?')[0];
    if (DEV_ONLY.test(file)) return [`${script.fileName} holds ${file}, which only the dev server reads. Load it behind import.meta.env.DEV.`];
    if (always.has(script.fileName) && !file.includes('node_modules') && renderedLength > MOST_BYTES) return [`${script.fileName}, which every page loads, holds ${file} (${Math.round(renderedLength / 1000)} KB). Load it only where it is used.`];
    return [];
  }));
}

/** Checks the site's own build, not the prerender's, which never reaches a visitor. */
export const devOnlyData: Plugin = {
  name: 'dev-only-data',
  apply: (config, { command }) => command === 'build' && !config.build?.ssr,
  generateBundle(_options, bundle) {
    const problems = dataThatMustNotShip(Object.values(bundle).filter(f => f.type === 'chunk'));
    if (problems.length) this.error(problems.join('\n'));
  },
};
