// CIV-5079: atlas/import-boundary flags imports, from code Vercel builds, of files .vercelignore leaves out of the upload.
import { join } from 'node:path';
import { RuleTester } from 'eslint';
import tseslint from 'typescript-eslint';
import { afterAll, describe, it } from 'vitest';
import atlas from './eslintImportBoundary.mjs';

RuleTester.describe = describe;
RuleTester.it = it;
RuleTester.afterAll = afterAll;

const ROOT = join(import.meta.dirname, '..', '..');
const tester = new RuleTester({ languageOptions: { parser: tseslint.parser, ecmaVersion: 2022, sourceType: 'module' } });
const inSrc = join(ROOT, 'src/utils/x.ts');

tester.run('atlas/import-boundary', atlas.rules['import-boundary'], {
  valid: [
    { filename: inSrc, code: "import { x } from '../../shared/config.js';" },
    // .vercelignore's exceptions stay importable.
    { filename: inSrc, code: "import { x } from '../../scripts/featureFlags.js';" },
    { filename: inSrc, code: "import { x } from '../../mcp/tools.js';" },
    { filename: inSrc, code: "import { x } from 'react';" },
  ],
  invalid: [
    { filename: inSrc, code: "import { x } from '../../pipeline/process-core.js';", errors: [{ messageId: 'ignored' }] },
    { filename: inSrc, code: "export { x } from '../../scripts/agents/lib/linear.js';", errors: [{ messageId: 'ignored' }] },
    { filename: inSrc, code: "const m = await import('../../pipeline/r2.js');", errors: [{ messageId: 'ignored' }] },
    { filename: inSrc, code: "import type { X } from '../../pipeline/process-core';", errors: [{ messageId: 'ignored' }] },
  ],
});
