import { describe, expect, it } from 'vitest';
import { newRecord, recordProblems, STEPS } from '../ops/askCheck';
import { notElsewhere } from '../ops/askCheckElsewhere';

// CIV-7858: a quote the reviewer found to be Ryan's was never let through as being about another item. The case is CIV-7591's.
const W = 'no unfixed fault that overstates service';
const BAR = `* **It counts against** \`stop_frequency\` **going public.** Ryan's bar on [CIV-7364](https://linear.app/x/issue/CIV-7364/should-mcp-tools) is "${W}", and the MCP gives the same wrong line.`;
const SHORT = `Ryan's bar on CIV-7364 is "${W}"`;
const why = (lines: string[], { words = W, about = 'CIV-7364', title = 'A card' } = {}) => notElsewhere(words, about, { id: 'CIV-1', title, source: [title, ...lines].join('\n\n') });
/** Each of these after a line that is fine by itself. */
const refusedWith = (cases: string[], says = '') => { for (const more of cases) expect(`${more} -> ${why([BAR, more])}`).toMatch(new RegExp(`-> (?!null).*${says}`)); };

describe('a quote the reviewer found to be his can be about another item (CIV-7858)', () => {
  it('where its one sentence names that item', () => {
    expect(why([BAR])).toBeNull();
    expect(why(['On December 15 Ryan took it off Studio\'s Live card ("i meant 2", one table only, [CIV-5473](https://linear.app/x/issue/CIV-5473/y)), but not out of the MCP.'], { words: 'i meant 2', about: 'CIV-5473' })).toBeNull();
    expect(why([BAR, `On civ-7364, "${W}" is the bar.`])).toBeNull();
  });
  it('not where another place names this item, no item, or the wrong one', () => {
    refusedWith([`On CIV-7364 and CIV-1, "${W}" is the bar.`], 'names this item too');
    refusedWith([`The bar here is "${W}".`, `We need ${W} here. CIV-7364 has more.`, `CIV-7364 has more. We need ${W}.`], 'doesn\'t name that item');
    expect(why([BAR], { about: 'CIV-7' })).toContain('doesn\'t name that item');
  });
  it('not where the words name an item or are in this one\'s title', () => {
    const title = 'Read far-apart stops that share a name as two stops (CIV-6368 item 19, Ryan picked 1)';
    expect(why([], { words: title, about: 'CIV-6368', title })).toContain('name an item');
    expect(why([SHORT.replace(W, 'as on civ 6368')], { words: 'as on civ 6368' })).toContain('name an item');
    expect(why([BAR], { title: `Ryan: ${W} (CIV-7364)` })).toContain('title');
  });
  it('not where two sentences read as one, or in a table', () => {
    for (const line of [`${SHORT}. "${W}" is the bar for this card too.`, `${SHORT}. this card needs ${W}.`, `${SHORT}; this card needs ${W}.`, `${SHORT}, and this card needs ${W}.`,
      `CIV-7364 has a bar. "${W}" is this card's.`, `CIV-7364 has a bar; "${W}" is this card's.`, `| CIV-7364 | this card needs "${W}" |`, `CIV-7364 is 5" wide. This card: "${W}`])
      expect(`${line} -> ${why([line])}`).not.toContain('-> null');
  });
  it('not where a full stop in another quote is all that parts them', () => {
    // The quote is blanked first, so its own full stop doesn't cut the sentence that names the item.
    expect(why([`On CIV-7364 the card said "Every 10. Until 9" and Ryan's bar is "${W}".`])).toBeNull();
  });
  it('not where a second place hides the words in marks, codes, links or line breaks', () => {
    refusedWith(['We need no unfixed fault that over**states** service.', 'We need no unfixed&nbsp;fault that overstates service.', 'We need no unfixed fault that over<b>states</b> service.', 'We need no unfixed fault&#160;that overstates service.',
      'We need no unfixed fault that over[states](https://x.y) service.', 'We need no unfixed fault\nthat overstates service.', 'We need no-unfixed-fault that overstates service.', 'We need no unf\u00adixed fault that overstates service.', 'We need NO UNFIXED FAULT that overstates service.']);
  });
  it('not where this item is named in another way', () => {
    for (const id of ['civ-1', '_CIV-1_', 'CIV\u20111', 'CIV&#8209;1', 'CIV 1', '[that card](https://linear.app/x/issue/CIV-1/y)'])
      refusedWith([`On CIV-7364 and ${id}, "${W}" is the bar.`], 'names this item too');
    // A longer number is another item.
    expect(why([`On CIV-7364 and CIV-12, "${W}" is the bar.`])).toBeNull();
  });
  it('not where the other item stands only in a link\'s address or in another quote', () => {
    for (const line of [`Ryan's [bar](https://linear.app/x/issue/CIV-7364/y) is "${W}".`, `Beside "CIV-7364 is live", Ryan's bar is "${W}".`]) expect(why([line])).toContain('doesn\'t name that item');
  });
  it('matches whole words, and refuses where the words also stand inside longer ones', () => {
    expect(why(['Ryan on CIV-7364: "art"'], { words: 'art' })).toBeNull();
    for (const more of ['The start.', 'A chart']) expect(why(['Ryan on CIV-7364: "art"', more], { words: 'art' })).toContain('can\'t be read');
  });
  it('and in the record only for the entry the reviewer marked as his, with a reason', () => {
    const base = newRecord({ id: 'CIV-1', title: 'A card', description: 'Ryan: "name both times"', comments: [{ body: BAR, createdAt: '2026-12-26T00:00:00Z' }] }, { name: 'fix/x', commit: 'abcdef1234', patch: 'p' }, '2026-12-30');
    const problems = ({ his = true as boolean | null, saw = 'It asks nothing of this card.', words = W }) => recordProblems({ ...base, noDifferences: true, steps: STEPS.map(step => ({ step, saw: 'done' })),
      notTaken: base.notTaken!.map(n => ({ ...n, his, because: 'on CIV-7364' })), quotes: [...base.quotes.map(q => ({ ...q, result: 'PASS' as const, saw: 'seen' })), { words, from: 'a comment', result: null, about: 'CIV-7364', saw }] }, 'p', () => true).join('\n');
    expect(base.notTaken!.map(n => n.words)).toEqual([W]);
    expect(problems({})).toBe('');
    expect(problems({ saw: ' ' })).toContain('doesn\'t say why');
    for (const his of [null, false]) expect(problems({ his })).toContain('is marked as about CIV-7364, but');
    // Another casing isn't the entry the reviewer confirmed.
    expect(problems({ words: W.toUpperCase() })).toContain('is marked as about CIV-7364, but');
  });
});
