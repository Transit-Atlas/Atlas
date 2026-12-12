/**
 * CIV-5123: the /internal Research page's rows, read from the two indexes on this Mac (Atlas-Internal studies/INDEX.md and
 * Atlas-Editorial research/INDEX.md), with each write-up's Status line. Dev server only (vite.config.ts); a missing
 * checkout is named in `missing`, never an error.
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { atlasInternalDir } from '../scripts/lib/atlasInternal';
import { atlasEditorialDir } from '../scripts/lib/atlasEditorial';
import { parseEditorialIndex, parseInternalIndex, statusLine, type ResearchIndexResponse, type ResearchRow, type ResearchSource } from '../shared/internalResearch';

/** The write-up file a row opens: the file itself, or a folder's README.md or INDEX.md. */
function writeUpFile(indexDir: string, path: string): string | null {
  const full = join(indexDir, path.split('#')[0]);
  if (!existsSync(full)) return null;
  if (!statSync(full).isDirectory()) return full.endsWith('.md') ? full : null;
  return ['README.md', 'INDEX.md'].map(f => join(full, f)).find(existsSync) ?? null;
}

function readIndex(source: ResearchSource, indexFile: string, parse: (md: string) => ResearchRow[]): ResearchRow[] | null {
  if (!existsSync(indexFile)) return null;
  const dir = dirname(indexFile);
  return parse(readFileSync(indexFile, 'utf8')).map(row => {
    const file = writeUpFile(dir, row.path);
    return { ...row, source, status: file ? statusLine(readFileSync(file, 'utf8')) : null };
  });
}

export function readResearchIndex(): ResearchIndexResponse {
  const internal = readIndex('internal', join(atlasInternalDir(), 'studies', 'INDEX.md'), parseInternalIndex);
  const editorial = readIndex('editorial', join(atlasEditorialDir(), 'research', 'INDEX.md'), parseEditorialIndex);
  return {
    rows: [...(internal ?? []), ...(editorial ?? [])],
    missing: [...(internal ? [] : ['internal' as const]), ...(editorial ? [] : ['editorial' as const])],
  };
}
