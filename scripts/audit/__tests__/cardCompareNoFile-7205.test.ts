import { describe, expect, it } from 'vitest';
import { emptyTally, failures, sortNoFile } from '../card-compare/diffOutputs';

const listed = new Set(['barrie', 'metroville']);
const known = new Set(['barrie', 'metroville', 'newtown']);

describe('card-compare and an agency with no route file (CIV-7205)', () => {
  it('fails, naming it, where the release lists the agency or nobody has heard of it', () => {
    const { failed, unreleased } = sortNoFile(['metroville', 'barie'], listed, known);
    expect(unreleased).toEqual([]);
    expect(failures(emptyTally(), [], failed)[0]).toContain('metroville (the release lists it but has no route file), barie (no agency by that name)');
  });

  it('passes a new agency the release does not list yet, and says which', () => {
    const { failed, unreleased } = sortNoFile(['newtown'], listed, known);
    expect(unreleased).toEqual(['newtown']);
    expect(failures(emptyTally(), [], failed)).toEqual([]);
  });
});
