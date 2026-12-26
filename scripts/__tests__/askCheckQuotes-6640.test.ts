import { describe, expect, it } from 'vitest';
import { ryanQuotes } from '../ops/askCheck';

// CIV-6640: ask-check took any quote near his name as his words. CIV-6453's description (as the ask-check record saved it)
// quoted a chat line, "Ryan's Pick A answer settles both", while saying it quotes no words of his: the gate could never pass.
describe('ryanQuotes takes only words said to be his (CIV-6640)', () => {
  const civ6453 = '**Ryan\'s pick:** none. No comment on [CIV-6368](https://linear.app/civic-minds/issue/CIV-6368/muses-leftover-branches-sort-take-the-good-ones-drop-the-rest-dec-18) records an answer from Ryan for item 2, Pick A or Pick B. The one chat line saying "Ryan\'s Pick A answer settles both" (abab08f1) quotes no words of his. This branch takes no side on either pick:';

  it('CIV-6453: a chat line quoted as not his is not his words', () => {
    expect(ryanQuotes(civ6453)).toEqual([]);
  });
  it('his name never reaches across a sentence end to a quote', () => {
    expect(ryanQuotes('Asked Ryan about it. The card says "every 15".')).toEqual([]);
  });
  it('a sentence that says the quote is not his is left out, wherever it says so', () => {
    expect(ryanQuotes('A chat claimed Ryan said "drop it".')).toEqual([]);
    expect(ryanQuotes('Ryan said "drop it", per a chat line.')).toEqual([]);
  });
  it('still takes his words led by his name, a date and a colon, or close by', () => {
    expect(ryanQuotes('Ryan, 2026-12-21: "keep both". Then: "and the map"')).toEqual(['keep both', 'and the map']);
    expect(ryanQuotes('Ryan said "keep both" on the call.')).toEqual(['keep both']);
    expect(ryanQuotes('Ryan, 2026-12-21, on the St. Clair card ("every 10"): "why 10"')).toEqual(['why 10']);
  });
  it('a line we wrote and called "Ryan\'s line" is our draft, with or without a word in between', () => {
    expect(ryanQuotes('**Ryan\'s line once it\'s live:** "Route 50 now says every 30 minutes."')).toEqual([]);
    expect(ryanQuotes('**Ryan\'s line, once the counts are final:** "On about 270 routes, cards now show."')).toEqual([]);
    expect(ryanQuotes('Ryan\'s new line: "Cards show both directions."')).toEqual([]);
    expect(ryanQuotes('Ryan\'s final line is "Cards show both directions."')).toEqual([]);
  });
  it('still takes his answer after "Ryan\'s line", and his other words led by "Ryan\'s"', () => {
    expect(ryanQuotes('Ryan\'s line was drafted; he answered "make it shorter".')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s line went to him and he picked "1".')).toEqual(['1']);
    expect(ryanQuotes('Ryan\'s reply to the line: "make it shorter"')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s rule: "Hide the row when it has no trips"')).toEqual(['Hide the row when it has no trips']);
  });
  it('his words about a line on the page are his, not a line we wrote (CIV-7300)', () => {
    expect(ryanQuotes('Ryan\'s words on line spacing: "make the rows tighter"')).toEqual(['make the rows tighter']);
    expect(ryanQuotes('Ryan\'s note on line colour: "the line should be thicker"')).toEqual(['the line should be thicker']);
    expect(ryanQuotes('Ryan\'s shared line pick: "drop the second line"')).toEqual(['drop the second line']);
    expect(ryanQuotes('Ryan\'s line pick: "drop the second line"')).toEqual(['drop the second line']);
  });
  it('our draft is still left out with the quote straight after "line"', () => {
    expect(ryanQuotes('Ryan\'s one line "Cards show both directions."')).toEqual([]);
    expect(ryanQuotes('**Ryan\'s new line:** “Cards show both directions.”')).toEqual([]);
  });
  it('a line headed as a draft, a suggestion or a proposal is ours, and so is one with a short bracket after it (CIV-7300)', () => {
    const heads = ['draft line', 'drafted line', 'suggested line', 'proposed line', 'new draft line', 'line (draft)', 'line (drafted)', 'line (proposed, second try)', 'suggested line (for the changelog)'];
    for (const head of heads) for (const name of ["Ryan's", 'Ryan’s']) {
      for (const led of [`${name} ${head}:`, `**${name} ${head}:**`, `**${name} ${head}**:`, `${name} **${head}**:`, `${name} ${head}`, `**${name} ${head}**`]) {
        expect(ryanQuotes(`${led} "Cards show both directions."`), led).toEqual([]);
        expect(ryanQuotes(`${led} “Cards show both directions.”`), led).toEqual([]);
      }
      expect(ryanQuotes(`${name} ${head}:"Cards show both directions."`), head).toEqual([]);
    }
  });
  it('his answer to a draft, and his words near one, are still his (CIV-7300)', () => {
    expect(ryanQuotes('Ryan\'s words: "make it shorter"')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s line (draft) went to him; he answered "make it shorter".')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s line (draft): he answered "make it shorter".')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s line (his words): "make it shorter"')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s note on the draft line: "make it shorter"')).toEqual(['make it shorter']);
    expect(ryanQuotes('Ryan\'s suggested line colour: "a darker blue"')).toEqual(['a darker blue']);
    expect(ryanQuotes('Ryan\'s draft: "drop the second line"')).toEqual(['drop the second line']);
  });
});
