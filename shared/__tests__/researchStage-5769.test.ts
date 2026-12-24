import { describe, expect, it } from 'vitest';
import { RESEARCH_ALL_STAGES, matchesStage, storyLinks } from '../internalResearch';
import { STORY_STAGES } from '../researchStories';

// CIV-5769 (Ryan: "should we have a status of each story that I can filter by", picked "yes"): each row on /internal/research
// carries its story's stage from the one list, and the page filters by it.
describe('research rows carry their story\'s stage (CIV-5769)', () => {
  const rows = [{ title: 'Frequent Service', href: 'gh/a' }, { title: 'Fare Data', href: 'gh/b' }];
  const stories = [{ href: '/research/frequent-service', research: 'Frequent Service', stage: 'Drafting' as const }];

  it('a row whose story has a page takes that story\'s stage; the rest have none', () => {
    const [story, other] = storyLinks(rows, stories);
    expect(story).toMatchObject({ href: '/research/frequent-service', story: true, stage: 'Drafting' });
    expect(other).not.toHaveProperty('stage');
  });

  it('the filter keeps every row for every stage, else only the stage picked', () => {
    const linked = storyLinks(rows, stories);
    expect(linked.filter(r => matchesStage(r, RESEARCH_ALL_STAGES))).toHaveLength(2);
    expect(linked.filter(r => matchesStage(r, 'Drafting')).map(r => r.title)).toEqual(['Frequent Service']);
    expect(linked.filter(r => matchesStage(r, 'Published'))).toHaveLength(0);
  });

  it('the stages are the settled list, in order', () => {
    expect(STORY_STAGES).toEqual(['Idea', 'Researching', 'Drafting', 'Ready for review', 'Published', 'Dropped']);
  });
});
