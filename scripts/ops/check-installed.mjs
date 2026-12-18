#!/usr/bin/env node
// CIV-6361: whether node_modules holds the versions package-lock.json names, for every package package.json lists.
// On 2026-12-17 the Mac's shared node_modules still held ten packages from before the Dec 14 Dependabot batch (jsdom
// 31.0.1 for 31.3.0), so BottomSheet's tests failed on the Mac and passed in the cloud. merge-ready.sh runs this
// before merging and after main moves, and reinstalls (npm ci) when it fails.
//
//   node scripts/ops/check-installed.mjs [dir]   exit 0: all match; 1: lists each package that differs
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

/** Each package.json dependency whose installed version is not the lockfile's, as "name installed (lockfile x)". */
export function installedMismatches(dir = '.') {
  // A checkout with no package.json or lockfile (merge-ready's own test repos) has nothing to check.
  if (!existsSync(join(dir, 'package.json')) || !existsSync(join(dir, 'package-lock.json'))) return [];
  const read = f => JSON.parse(readFileSync(join(dir, f), 'utf8'));
  const pkg = read('package.json'), lock = read('package-lock.json');
  const names = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies }).sort();
  const out = [];
  for (const name of names) {
    const want = lock.packages?.[`node_modules/${name}`]?.version;
    if (!want) continue; // an optional package not for this platform
    const file = join(dir, 'node_modules', name, 'package.json');
    const have = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).version : 'missing';
    if (have !== want) out.push(`${name} ${have} (lockfile ${want})`);
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const off = installedMismatches(process.argv[2] ?? '.');
  if (off.length) {
    console.error(`node_modules differs from package-lock.json in ${off.length} package(s): ${off.join(', ')}`);
    process.exit(1);
  }
}
