import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CIV-4966 (follow-up to CIV-4920, Ryan: "The hover on here is not smmooth at all too"): every transition in src/ takes its
// timing from the shared tokens in src/styles.ts. A hover uses HOVER_TRANSITION; anything else names TRANSITION_FAST,
// TRANSITION_BASE or TRANSITION_SLOW. A bare transition-colors or transition-all (Tailwind's default timing) fails here.
const BARE = /transition-(colors|all)(?!\s*\$\{TRANSITION_(FAST|BASE|SLOW)\})/;

describe('no bare transition-colors or transition-all outside the shared styles (CIV-4966)', () => {
  const files = execSync('git ls-files "src/*.ts" "src/*.tsx"', { encoding: 'utf8' }).split('\n')
    .filter(f => f && !f.includes('__tests__') && f !== 'src/styles.ts');
  it('finds the source files', () => expect(files.length).toBeGreaterThan(100));
  it('every transition-colors / transition-all names a shared timing token', () => {
    const bare = files.flatMap(f => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => BARE.test(line) ? [`${f}:${i + 1}`] : []));
    expect(bare).toEqual([]);
  });
  // CIV-4966 follow-up: animation timings too. A typed duration-N or ease-* class outside src/styles.ts fails; it names
  // TRANSITION_INSTANT / FAST / BASE / SLOW instead. ModeTransition's staged [transition:...] values (named FOLD_* constants
  // with their own delays) and inline style strings aren't classes and are left as they are.
  it('no typed duration or easing class outside the shared styles', () => {
    const TYPED = /(^|[\s'"`])(?:[a-z-]+:)*(duration-\d+|ease-(?:out|in|in-out|linear))(?=[\s'"`]|$)/;
    const typed = files.flatMap(f => readFileSync(f, 'utf8').split('\n').flatMap((line, i) => {
      const t = line.trim();
      if (t.startsWith('*') || t.startsWith('//') || t.startsWith('/*') || /\.style\.transition\s*=/.test(line)) return [];
      return TYPED.test(line) ? [`${f}:${i + 1}`] : [];
    }));
    expect(typed).toEqual([]);
  });
});
