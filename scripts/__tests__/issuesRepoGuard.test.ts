import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ISSUES_REPO } from '../agents/lib/github';

// CIV-4572: Atlas's issues live in the private ISSUES_REPO. A workflow on the public repo reaches it only with the
// ATLAS_INTERNAL_ISSUES_TOKEN secret: the run's own token sees just the repo it runs in, so a step that files issues
// without it would fail, or file in the public repo.
const DIR = '.github/workflows';
const steps = readdirSync(DIR).filter(f => f.endsWith('.yml')).flatMap(file =>
  readFileSync(join(DIR, file), 'utf8').split(/\n\s*- (?=name:|uses:|run:)/).map(text => ({ file, text })));
const ISSUE_SCRIPTS = /scripts\/(ops\/(uptime-check|publisher-email-issues)|feeds\/feed-problem-watch|agents\/bug-triage|audit\/find-expired-feed-links)\.ts/;

describe('workflow steps that touch issues use the issues repo (CIV-4572)', () => {
  const ghIssue = steps.filter(s => /\bgh issue\b/.test(s.text) || /find-expired-feed-links\.ts/.test(s.text));
  it.each(ghIssue.map(s => [s.file, s.text.split('\n')[0], s.text]))('%s: %s', (_f, _n, text) => {
    expect(text).toContain(`GH_REPO: ${ISSUES_REPO}`);
    expect(text).toContain('GH_TOKEN: ${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}');
  });

  const scripts = steps.filter(s => ISSUE_SCRIPTS.test(s.text) && !/find-expired-feed-links/.test(s.text));
  it.each(scripts.map(s => [s.file, s.text.split('\n')[0], s.text]))('%s: %s', (_f, _n, text) => {
    expect(text).toContain('ISSUES_TOKEN: ${{ secrets.ATLAS_INTERNAL_ISSUES_TOKEN }}');
  });

  it('finds the steps it guards', () => {
    expect(ghIssue.length).toBeGreaterThanOrEqual(6);
    expect(scripts.length).toBeGreaterThanOrEqual(4);
  });
});
