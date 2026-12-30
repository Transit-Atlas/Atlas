// CIV-7915: TypeScript 7 (`@typescript/native`) runs the type checks, with 6 beside it as `typescript`. Both bring a `tsc`, and which
// one npm links is only its order of install, so a later install could quietly put the checks back on 6.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { expect, it } from 'vitest';

const pinned = (JSON.parse(readFileSync('package.json', 'utf8')) as { devDependencies: Record<string, string> }).devDependencies;

it('pins both versions exactly', () => {
  expect(pinned['@typescript/native']).toMatch(/^npm:typescript@7\.\d+\.\d+$/);
  expect(pinned.typescript).toMatch(/^npm:@typescript\/typescript6@6\.\d+\.\d+$/);
});

// Skipped only where the packages are older than this pin (a Mac before its next npm install); GitHub always installs them.
it.skipIf(!process.env.GITHUB_ACTIONS && !existsSync('node_modules/@typescript/native'))('checks types with the pinned TypeScript 7', () => {
  const said = execFileSync(resolve('node_modules/.bin/tsc'), ['--version'], { encoding: 'utf8' });
  expect(said.trim()).toBe(`Version ${pinned['@typescript/native'].split('@').at(-1)}`);
});
