/**
 * CIV-5082 (Ryan, 2026-12-11, picked 1, after "Why isnt the story in editorial repo idgi" and "What is best in long term"):
 * unpublished research stories live only in the private Atlas-Editorial repo, under site/stories/<slug>/ (page, copy, data,
 * tests; index.ts default-exports its EditorialDraft). The dev server reads them from a local checkout, the way findRule reads
 * Atlas-Internal; a build never does. Publishing a story moves its folder into Atlas after Ryan's OK.
 *
 * - `virtual:research-drafts` exports RESEARCH_EDITORIAL_DRAFTS (each story's index.ts, in its `order`) and
 *   EDITORIAL_DRAFTS_MISSING. On a build (public and beta alike), or with no checkout, the list is empty.
 * - A story imports Atlas's own code as `@atlas/<path>`; its bare imports (react, maplibre-gl) resolve from Atlas, so the
 *   page and the app share one React.
 * - A build fails if any module from the checkout got into the bundle.
 */
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

const EDITORIAL_DIR_DEFAULT = join(homedir(), 'Developer/Code/Platforms/Atlas-Editorial');
const EDITORIAL_DRAFTS_MODULE = 'virtual:research-drafts';
const RESOLVED = `\0${EDITORIAL_DRAFTS_MODULE}`;
const ATLAS_ROOT = resolve(import.meta.dirname, '..');

/**
 * The checkout's folder: ATLAS_EDITORIAL_DIR, else the usual place on this Mac, spelled as it really is on disk.
 * CIV-5767 follow-up (2026-12-14): the default says "Atlas-Editorial" but the folder is "Atlas-editorial". The Mac's disk
 * ignores case, so the drafts loaded, but the dev server's file watcher reports the real spelling, never matched a loaded
 * module, and the drafts on 5182 stayed stale until a restart. realpathSync.native returns the on-disk spelling.
 */
export function editorialDir(env: NodeJS.ProcessEnv = process.env): string {
  const dir = resolve(env.ATLAS_EDITORIAL_DIR || EDITORIAL_DIR_DEFAULT);
  return existsSync(dir) ? realpathSync.native(dir) : dir;
}

/** Where the draft stories sit in the checkout, or null when there is no checkout. */
export function editorialStoriesDir(dir = editorialDir()): string | null {
  const stories = join(dir, 'site', 'stories');
  return existsSync(stories) ? stories : null;
}

/** Each story's index file, by folder name; a folder without one is skipped. */
function editorialStoryEntries(stories: string): string[] {
  return readdirSync(stories, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort()
    .flatMap(name => ['index.ts', 'index.tsx'].map(f => join(stories, name, f)).filter(existsSync).slice(0, 1));
}

/** The virtual module's source: the stories' index files, or an empty list. */
function editorialDraftsSource(entries: readonly string[], missing: boolean): string {
  const imports = entries.map((f, i) => `import d${i} from ${JSON.stringify(f)};`).join('\n');
  return `${imports}\nexport const RESEARCH_EDITORIAL_DRAFTS = [${entries.map((_, i) => `d${i}`).join(', ')}].sort((a, b) => a.order - b.order);\nexport const EDITORIAL_DRAFTS_MISSING = ${missing};\n`;
}

/** The plugin: on the dev server (and in tests), the checkout's drafts; on a build, none. */
export function editorialDrafts(command: 'serve' | 'build'): Plugin {
  const dir = editorialDir();
  const stories = command === 'serve' ? editorialStoriesDir(dir) : null;
  const inCheckout = (id: string | undefined) => !!id && resolve(id).startsWith(`${dir}/`);
  return {
    name: 'atlas-editorial-drafts',
    enforce: 'pre',
    config: () => ({
      resolve: { alias: [{ find: /^@atlas\//, replacement: `${ATLAS_ROOT}/` }] },
      ...(stories ? { server: { fs: { allow: [dir] } } } : {}),
    }),
    configureServer() {
      if (!stories) console.info(`[atlas] Research drafts not loaded: no Atlas-Editorial checkout at ${dir} (set ATLAS_EDITORIAL_DIR).`);
    },
    async resolveId(source, importer, options) {
      if (source === EDITORIAL_DRAFTS_MODULE) return RESOLVED;
      // A story's bare imports resolve from Atlas, so there is one React and Atlas's own packages.
      if (inCheckout(importer) && !/^[./\0]|^@atlas\/|^virtual:/.test(source) && !source.startsWith('/')) {
        return this.resolve(source, join(ATLAS_ROOT, 'src', 'main.tsx'), { ...options, skipSelf: true });
      }
      return null;
    },
    load(id) {
      if (id !== RESOLVED) return null;
      return editorialDraftsSource(stories ? editorialStoryEntries(stories) : [], command === 'serve' && !stories);
    },
    // Tailwind reads the stories' class names too, on the dev server only.
    transform(code, id) {
      if (!stories || !id.endsWith('/src/styles/index.css')) return null;
      return `${code}\n@source ${JSON.stringify(join(dir, 'site'))};\n`;
    },
    generateBundle(_, bundle) {
      for (const chunk of Object.values(bundle)) {
        if (chunk.type !== 'chunk') continue;
        const leaked = Object.keys(chunk.modules).find(id => inCheckout(id));
        if (leaked) this.error(`CIV-5082: a research draft from Atlas-Editorial got into the build (${leaked}). Drafts load on the dev server only.`);
      }
    },
  };
}
