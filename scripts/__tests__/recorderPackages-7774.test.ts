import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { RECORDER_SETTINGS } from '../live/recorder-daily-deploy';
import { bundledFiles, changedPackages, packageOfFile, recorderPackages, type Lock } from '../live/recorder-packages';
// @ts-ignore plain .mjs script, no types (an error in some configs, not others)
import { recorderSources } from '../live/recorder-sources.mjs';

// CIV-7774: the recorder is deployed only when something it is made of changed, so nothing it is made of may be missing here.
describe('everything the Live recorder is made of is compared', () => {
  const lock = JSON.parse(readFileSync('package-lock.json', 'utf8')) as Lock;

  it('every file of this repo in its bundle is in its list', async () => {
    const own = (await bundledFiles()).filter(f => packageOfFile(f) === null);
    expect(own.length).toBeGreaterThan(10);
    expect(own.filter(f => !recorderSources().includes(f))).toEqual([]);
  });
  it('its packages are found, those another package brings in included, and the lock has each one', async () => {
    const packages = await recorderPackages();
    expect(packages).toEqual(expect.arrayContaining(['node_modules/gtfs-realtime-bindings', 'node_modules/protobufjs']));
    expect(packages.filter(p => !lock.packages?.[p]?.version)).toEqual([]);
  });
  it('its settings are files that exist', () => {
    expect(RECORDER_SETTINGS.filter(f => !existsSync(f))).toEqual([]);
  });
});

describe('a new version of a bundled package', () => {
  const before: Lock = { packages: { 'node_modules/protobufjs': { version: '8.8.1', integrity: 'a' }, 'node_modules/long': { version: '5.3.2', integrity: 'b' }, 'node_modules/react': { version: '19.0.0', integrity: 'c' } } };
  const packages = ['node_modules/long', 'node_modules/protobufjs'];
  const after = (over: Lock['packages']): Lock => ({ packages: { ...before.packages, ...over } });
  it('is named with both versions, and one that only the site uses is not', () => {
    expect(changedPackages(packages, before, before)).toEqual([]);
    expect(changedPackages(packages, before, after({ 'node_modules/react': { version: '20.0.0', integrity: 'd' } }))).toEqual([]);
    expect(changedPackages(packages, before, after({ 'node_modules/protobufjs': { version: '8.9.0', integrity: 'd' } }))).toEqual(['node_modules/protobufjs (8.8.1 to 8.9.0)']);
  });
  it('counts when it is new to the recorder, or has the same version with other contents', () => {
    expect(changedPackages(['node_modules/new'], before, after({ 'node_modules/new': { version: '1.0.0' } }))).toEqual(['node_modules/new (none to 1.0.0)']);
    expect(changedPackages(packages, before, after({ 'node_modules/long': { version: '5.3.2', integrity: 'z' } }))).toHaveLength(1);
  });
  it('is found from any bundled file, scoped and nested packages included', () => {
    expect(packageOfFile('node_modules/protobufjs/src/reader.js')).toBe('node_modules/protobufjs');
    expect(packageOfFile('../../Atlas/node_modules/@protobufjs/float/index.js')).toBe('node_modules/@protobufjs/float');
    expect(packageOfFile('node_modules/a/node_modules/b/index.js')).toBe('node_modules/a/node_modules/b');
    expect(packageOfFile('shared/liveJoin.ts')).toBeNull();
  });
});
