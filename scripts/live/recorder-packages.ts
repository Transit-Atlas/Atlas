/**
 * CIV-7774: the npm packages the Live recorder bundles, and which of them have another version than they had at a commit.
 * recorder-sources.mjs lists only files of this repo, so until this a new package version reached the recorder only because
 * the morning deploy replaced it every day, changed or not.
 */
import { build } from 'esbuild';
// @ts-ignore plain .mjs script, no types (an error in some configs, not others)
import { RECORDER_ENTRY } from './recorder-sources.mjs';

/** A package-lock.json, as far as this reads it. */
export interface Lock { packages?: Record<string, { version?: string; integrity?: string }> }

/** The lock's own name for the package a bundled file is in ("node_modules/long"), or null for a file of this repo. */
export function packageOfFile(path: string): string | null {
  const at = path.indexOf('node_modules/');
  return at < 0 ? null : /^(?:node_modules\/(?:@[^/]+\/)?[^/]+\/)+/.exec(path.slice(at))?.[0].slice(0, -1) ?? null;
}

/** Every file the recorder's bundle takes in, as the bundler itself says, not as read from the imports. */
export async function bundledFiles(entry: string = RECORDER_ENTRY): Promise<string[]> {
  const { metafile } = await build({
    entryPoints: [entry], bundle: true, write: false, metafile: true, logLevel: 'silent', format: 'esm', platform: 'neutral',
    mainFields: ['workerd', 'browser', 'module', 'main'], conditions: ['workerd', 'worker', 'browser'], external: ['node:*', 'cloudflare:*'],
  });
  return Object.keys(metafile.inputs).sort();
}

/** Every package in the recorder's bundle, those its own packages bring in included. */
export async function recorderPackages(): Promise<string[]> {
  return [...new Set((await bundledFiles()).flatMap(f => packageOfFile(f) ?? []))].sort();
}

/** Those of `packages` whose version or contents differ between two locks, each with its two versions. */
export function changedPackages(packages: readonly string[], before: Lock, after: Lock): string[] {
  return packages.flatMap(p => {
    const was = before.packages?.[p], is = after.packages?.[p];
    return was?.version === is?.version && was?.integrity === is?.integrity ? [] : [`${p} (${was?.version ?? 'none'} to ${is?.version ?? 'none'})`];
  });
}
