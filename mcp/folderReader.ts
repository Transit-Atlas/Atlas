/**
 * Reads the MCP's ready-made JSON files from a folder laid out like the published ones (the split release, or the private
 * Live bucket's dry run): the local server's stand-in for the hosted Worker's readers (CIV-1864). Null for a missing file.
 * A folder whose manifest says `packs` (CIV-6370 fix 3) gives each packed file from its byte range, as the Worker does.
 */
import { closeSync, existsSync, openSync, readFileSync, readSync } from 'node:fs';
import { join } from 'node:path';
import { packAware, type SplitRead } from '../shared/mcpSplitStore';

export function folderReader(dir: string): SplitRead {
  return packAware(
    async path => { const f = join(dir, path); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; },
    async (path, offset, length) => {
      const f = join(dir, path);
      if (!existsSync(f)) return null;
      const fd = openSync(f, 'r');
      try {
        const buf = Buffer.alloc(length);
        readSync(fd, buf, 0, length, offset);
        return buf.toString('utf8');
      } finally { closeSync(fd); }
    },
  );
}
