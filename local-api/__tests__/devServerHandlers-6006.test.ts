// CIV-6006: the local API crashed at start ("reading 'fetch'") because api-dev-server.ts imported a handler whose default
// export had been removed. Read as text, no server and no network: every handler it imports must exist and export a default with `fetch`.
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(__dirname, '../..');
const server = readFileSync(resolve(root, 'api-dev-server.ts'), 'utf8');
const imports = [...server.matchAll(/\{\s*default:\s*(\w+)\s*\}\s*=\s*await import\('\.\/(local-api\/[\w-]+)\.js'\)/g)].map(m => ({ name: m[1], file: `${m[2]}.ts` }));

describe('api-dev-server.ts handlers (CIV-6006)', () => {
  it('finds the handler imports', () => expect(imports.length).toBeGreaterThan(5));
  for (const { name, file } of imports) {
    it(`${file} has a default export with fetch`, () => {
      expect(existsSync(resolve(root, file))).toBe(true);
      const src = readFileSync(resolve(root, file), 'utf8');
      const m = src.match(/export default\s*(\{[\s\S]*?\n\}|\{[^\n]*\}|\w+)/);
      expect(m, `${file} has no default export`).not.toBeNull();
      expect(m![1].includes('fetch') || (/^\w+$/.test(m![1]) && new RegExp(`${m![1]}\\s*=\\s*\\{[^}]*fetch`).test(src))).toBe(true);
      expect(server).toContain(`${name}.fetch`);
    });
  }
});
