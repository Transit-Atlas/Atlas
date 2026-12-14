import { describe, expect, it } from 'vitest';
import { versionCommit } from '../mcpCallLog';

// CIV-5498 (Ryan, on two "0.33.8" builds: "what is the difference idgi"): each version row shows its build date, read
// from the commit its stamp names.
describe('a version names its commit (CIV-5498)', () => {
  it('reads the commit from a stamped version', () => {
    expect(versionCommit('0.33.8+eca491f')).toBe('eca491f');
    expect(versionCommit('0.33.8+7a6431a')).toBe('7a6431a');
  });
  it('a bare or missing version has none', () => {
    expect(versionCommit('0.33.8')).toBeNull();
    expect(versionCommit(null)).toBeNull();
  });
});
