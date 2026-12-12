// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import InfoPanel, { type HelpContext } from '../InfoPanel';

/** The panel's paragraphs and link labels, in order: what a reader sees. */
function panel(ctx: HelpContext) {
  const { container } = render(<InfoPanel open onClose={() => {}} agencies={[]} helpContext={ctx} />);
  const paragraphs = [...container.querySelectorAll('p')].map(p => p.textContent ?? '');
  const links = [...container.querySelectorAll('a')].map(a => (a.textContent ?? '').trim()).filter(Boolean);
  return { paragraphs, links };
}

const checks = { expiredFeedCheckCount: 4, expiredFeedCheckSince: '2026-09-01', lastFeedCheckAt: '2026-10-26' };
const site = 'https://www.example.org';

// CIV-1061: the approved E1–E8 text (CIV-1051), word for word. The pieces refactor must not change a character.
describe('explainer text is pinned (CIV-1061)', () => {
  it('E1, N2', () => {
    expect(panel({ topic: 'outdated-schedule', agencyName: 'Grand River Transit', expDateStr: 'Apr 26, 2026', websiteUrl: site, ...checks })).toMatchSnapshot();
  });
  it('E1, N2 with no check count', () => {
    expect(panel({ topic: 'outdated-schedule', agencyName: 'Grand River Transit', expDateStr: 'Apr 26, 2026', lastRefreshedAt: '2026-10-20' })).toMatchSnapshot();
  });
  it('E1, N3 (kept by hand)', () => {
    expect(panel({ topic: 'outdated-schedule', agencyName: 'Grand River Transit', expDateStr: 'Apr 26, 2026', manualFeedSource: true, websiteUrl: site })).toMatchSnapshot();
  });
  it('E2', () => {
    expect(panel({ topic: 'new-schedule-data', agencyName: 'Grand River Transit', lastRefreshedAt: '2026-10-20', websiteUrl: site })).toMatchSnapshot();
  });
  it('E3', () => {
    expect(panel({ topic: 'corrected-data', agencyName: 'Fred Transit', overrideNote: 'This schedule is from January 2026.' })).toMatchSnapshot();
  });
  it('E4', () => {
    expect(panel({ topic: 'beta-rollout', agencyName: 'Metz' })).toMatchSnapshot();
  });
  it('E5', () => {
    expect(panel({ topic: 'route-data-quality', agencyName: 'TTC' })).toMatchSnapshot();
  });
  it('E6', () => {
    expect(panel({ topic: 'no-route-shape' })).toMatchSnapshot();
  });
  it('E7', () => {
    expect(panel({ topic: 'edge-gap-allowance' })).toMatchSnapshot();
  });
  it('E8', () => {
    expect(panel({ topic: 'weekday-variation', websiteUrl: site })).toMatchSnapshot();
  });
  // CIV-1199 (Ryan, 2026-11-14): approved word for word.
  it('E9', () => {
    const p = panel({ topic: 'route-rating', filterNotice: 'This route doesn’t run every 15 min or better for all of 3–7 PM.' });
    expect(p.paragraphs).toEqual(expect.arrayContaining([
      'This route doesn’t run every 15 min or better for all of 3–7 PM. A part of the route runs less often than the rest.',
      'We check the shared stretch and each branch separately, which means one busier part can’t make the whole route look more frequent than it is.',
      'If something looks wrong, report it with the flag on this card.',
    ]));
  });
});

// CIV-4175 (Ryan picked 1): under "report it below", a Technical details link opens the agency's own GitHub issue.
describe('corrected data: Technical details link (CIV-4175)', () => {
  const issue = 'https://github.com/Transit-Atlas/Atlas-Internal/issues/2285';
  it('links the agency issue under Report a problem', async () => {
    const { TECHNICAL_DETAILS_LABEL, REPORT_A_PROBLEM } = await import('../../../shared/noticeCopy');
    const { container } = render(<InfoPanel open onClose={() => {}} agencies={[]} helpContext={{ topic: 'corrected-data', agencyName: 'Brampton Transit', overrideNote: 'A note.', issueUrl: issue }} />);
    const links = [...container.querySelectorAll('a')].filter(a => (a.textContent ?? '').trim());
    expect(links.map(a => a.textContent!.trim())).toEqual([REPORT_A_PROBLEM, TECHNICAL_DETAILS_LABEL]);
    expect(links[1].getAttribute('href')).toBe(issue);
  });
  // CIV-4648 (Ryan picked 1): the issue is private, so a visitor's build shows the correction notice without the link.
  it('a visitor (production build) sees Report a problem but no Technical details link', async () => {
    vi.stubEnv('DEV', false);
    try {
      const { TECHNICAL_DETAILS_LABEL, REPORT_A_PROBLEM } = await import('../../../shared/noticeCopy');
      const { container } = render(<InfoPanel open onClose={() => {}} agencies={[]} helpContext={{ topic: 'corrected-data', agencyName: 'Brampton Transit', overrideNote: 'A note.', issueUrl: issue }} />);
      const links = [...container.querySelectorAll('a')].map(a => (a.textContent ?? '').trim()).filter(Boolean);
      expect(links).toEqual([REPORT_A_PROBLEM]);
      expect(links).not.toContain(TECHNICAL_DETAILS_LABEL);
    } finally { vi.unstubAllEnvs(); }
  });
  it('shows no link where the agency has no issue, and on no other panel', async () => {
    const { TECHNICAL_DETAILS_LABEL } = await import('../../../shared/noticeCopy');
    expect(panel({ topic: 'corrected-data', agencyName: 'Fred Transit', overrideNote: 'A note.' }).links).not.toContain(TECHNICAL_DETAILS_LABEL);
    expect(panel({ topic: 'outdated-schedule', agencyName: 'Fred Transit', expDateStr: 'Apr 26, 2026', websiteUrl: site, issueUrl: issue }).links).not.toContain(TECHNICAL_DETAILS_LABEL);
  });
});
