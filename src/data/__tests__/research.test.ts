import { Moon } from 'lucide-react';
import { describe, expect, it } from 'vitest';
import { newestResearch, RESEARCH, type ResearchEntry } from '../research';

// CIV-5082: every story is a draft in Atlas-Editorial for now (their card words are tested there), so these use stand-ins.
const entry = (href: string, published: string): ResearchEntry => ({ href, Icon: Moon, kind: 'Story', title: href, body: 'Body.', linkText: 'Link', published, picture: '/assets/research/share/x' });

describe('research list (CIV-1205)', () => {
  it('gives the newest entries first, so a new page reaches the About page on its own', () => {
    const list = [entry('/research/old', '2026-01-01'), entry('/research/new', '2099-01-01'), entry('/research/mid', '2026-06-01')];
    expect(newestResearch(2, list).map(e => e.href)).toEqual(['/research/new', '/research/mid']);
  });

  it('has one entry per page, each with a date', () => {
    expect(new Set(RESEARCH.map(e => e.href)).size).toBe(RESEARCH.length);
    for (const e of RESEARCH) expect(e.published).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
