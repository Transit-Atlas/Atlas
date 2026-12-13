// CIV-4750: lint only what tsc and the guard tests can't see: React's hook rules. rules-of-hooks must stay clean;
// exhaustive-deps findings that exist today are listed in scripts/lint-baseline.json, which may only shrink
// (scripts/audit/check-lint.mjs, npm run check:lint). Adding a missing dependency makes an effect re-run, so each
// listed one is fixed by its area's chat after a look at that effect, never in bulk.
import tseslint from 'typescript-eslint';
import reactHooks from 'eslint-plugin-react-hooks';
import atlas from './scripts/audit/eslintImportBoundary.mjs';

export default [
  { ignores: ['**/node_modules/**', 'dist/**', 'public/**', '**/*.d.ts'] },
  {
    files: ['src/**/*.{ts,tsx}', 'shared/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    // typescript-eslint is loaded so existing `eslint-disable @typescript-eslint/...` comments name a known rule.
    plugins: { 'react-hooks': reactHooks, '@typescript-eslint': tseslint.plugin },
    linterOptions: { reportUnusedDisableDirectives: 'off' },
    rules: {
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
    },
  },
  // CIV-5079: code Vercel builds (and the Workers) may not import what .vercelignore leaves out (pipeline/, most of
  // scripts/). Imports that exist today are in the baseline's "boundaries" list, which may only shrink.
  {
    files: ['src/**/*.{ts,tsx}', 'shared/**/*.{ts,tsx}', 'api/**/*.{ts,tsx}', 'workers/**/*.{ts,tsx}'],
    languageOptions: { parser: tseslint.parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    plugins: { atlas },
    rules: { 'atlas/import-boundary': 'error' },
  },
];
