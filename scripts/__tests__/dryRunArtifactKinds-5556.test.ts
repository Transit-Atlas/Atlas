/**
 * CIV-5556: dry runs uploaded only <slug>.json, -stops-meta and -stop-edges, so a change to the sections file or the
 * combined stretches file (CIV-1092) never showed in a compare. The artifact now copies both, and the compare counts them.
 */
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { describe, expect, it } from 'vitest';
import { fileChangeNotes, readSide, SECTIONS_FILES_LABEL, STRETCHES_FILES_LABEL } from '../audit/compare-dry-runs';

describe('the dry-run artifact carries every compared kind (CIV-5556)', () => {
  it('copies and uploads route, stops-meta, stop-edges, sections and stretches files', () => {
    const yml = readFileSync('.github/workflows/rebuild-release.yml', 'utf8');
    const step = yml.slice(yml.indexOf("- name: Collect every agency's route JSON"), yml.indexOf('- name: Upload every agency\'s route JSON'));
    for (const kind of ['stops-meta', 'stop-edges', 'sections', 'stretches']) {
      expect(step).toContain(`cp "$dir$slug-${kind}.json" "tmp/agency-json/${kind}/$slug-${kind}.json"`);
    }
    const upload = yml.slice(yml.indexOf("- name: Upload every agency's route JSON"));
    for (const kind of ['stops-meta', 'stop-edges', 'sections', 'stretches']) expect(upload).toContain(`tmp/agency-json/${kind}/*.json`);
  });

  it('reads sections and stretches apart from the agency files, and counts changed agencies by content', () => {
    const side = (body: string) => {
      const dir = mkdtempSync(join(tmpdir(), 'side-'));
      mkdirSync(join(dir, 'sections')); mkdirSync(join(dir, 'stretches'));
      writeFileSync(join(dir, 'ttc.json'), '{"type":"FeatureCollection","features":[]}');
      writeFileSync(join(dir, 'sections', 'ttc-sections.json'), '{}');
      writeFileSync(join(dir, 'stretches', 'ttc-stretches.json'), body);
      return readSide(dir);
    };
    const base = side('{"a":1}'), change = side('{"a":2}');
    expect([...change.agencies.keys()]).toEqual(['ttc']);
    expect([...change.stretches.keys()]).toEqual(['ttc']);
    expect(fileChangeNotes(STRETCHES_FILES_LABEL, base.stretches, change.stretches)).toEqual([`${STRETCHES_FILES_LABEL}: 1 of 1 agencies changed (ttc).`]);
    expect(fileChangeNotes(SECTIONS_FILES_LABEL, base.sections, change.sections)).toEqual([`${SECTIONS_FILES_LABEL}: 0 of 1 agencies changed.`]);
  });
});

describe('the report names each file kind by what it holds (CIV-6531)', () => {
  it("never calls the map's stretches file plain 'Stretches files', and points card stretch rows to card rows", () => {
    // CIV-6520's dry run read "Stretches files: 0 changed" as "no Shared stretch row changed" while 95 agencies' rows moved.
    const src = readFileSync('scripts/audit/compare-dry-runs.ts', 'utf8');
    expect(src).not.toMatch(/['`]Stretches files['`:]/);
    expect(src).not.toMatch(/['`]Sections files['`:]/);
    expect(STRETCHES_FILES_LABEL).toContain('map');
    expect(STRETCHES_FILES_LABEL).toContain('counted under card rows');
    expect(SECTIONS_FILES_LABEL).toContain('colour');
  });
});
