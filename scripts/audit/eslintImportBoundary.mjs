/**
 * CIV-5079: an ESLint rule (atlas/import-boundary) for the code Vercel builds and the Workers deploy: src/, shared/, api/
 * and workers/ may not import a file .vercelignore leaves out of the upload (pipeline/, scripts/* except its listed
 * exceptions, types/ ...). Such an import breaks the Vercel build, which before showed up only in check:vercel (npm ci
 * plus two full builds) at merge. The ignored set is read from git with .vercelignore itself (as
 * scripts/vercelignore-build-graph.test.ts does), so the list is never retyped here.
 *
 * Imports that exist today are listed in scripts/lint-baseline.json ("boundaries"), which may only shrink
 * (scripts/audit/check-lint.mjs).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');

let ignored;
/** Every tracked or new file .vercelignore keeps out of the upload, as repo paths. */
function vercelIgnored() {
  ignored ??= new Set(execFileSync('git', ['ls-files', '--cached', '--others', '--ignored', '--exclude-from=.vercelignore'], {
    cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
  }).split('\n').filter(Boolean));
  return ignored;
}

/** The repo file a relative import names, or null (a package, or a file that doesn't exist). */
function resolveImport(fromFile, spec) {
  if (!spec.startsWith('.')) return null;
  const base = resolve(dirname(fromFile), spec.split('?')[0]);
  const candidates = [base, base.replace(/\.js$/, '.ts'), base.replace(/\.js$/, '.tsx'), `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, join(base, 'index.ts')];
  const file = candidates.find(c => existsSync(c) && statSync(c).isFile());
  return file ? relative(ROOT, file) : null;
}

const importBoundary = {
  meta: {
    type: 'problem',
    docs: { description: 'Code Vercel builds may not import files .vercelignore leaves out of the upload (CIV-5079).' },
    schema: [],
    messages: {
      ignored: '{{target}} is left out of the Vercel upload by .vercelignore, so this import breaks the Vercel build. Move the shared code into shared/ (or add a .vercelignore exception if the build really needs the file).',
    },
  },
  create(context) {
    const check = (node, source) => {
      if (!source || typeof source.value !== 'string') return;
      const target = resolveImport(context.filename, source.value);
      if (target && vercelIgnored().has(target)) context.report({ node: source, messageId: 'ignored', data: { target } });
    };
    return {
      ImportDeclaration: node => check(node, node.source),
      ExportNamedDeclaration: node => check(node, node.source),
      ExportAllDeclaration: node => check(node, node.source),
      ImportExpression: node => check(node, node.source.type === 'Literal' ? node.source : null),
    };
  },
};

export default { rules: { 'import-boundary': importBoundary } };
