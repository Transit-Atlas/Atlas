import { describe, expect, it } from 'vitest';
import { briefOf, newRecord, recordComment, recordProblems, rereadRecord, STEPS, type AskRecord } from '../ops/askCheck';
import { readHisWords, ryanQuotes, WHY_MAYBE_OURS, WHY_OURS, WHY_UNCLEAR } from '../ops/ryanWords';

// CIV-7687: CIV-7033's check asked the reviewer to pass or fail four phrases that aren't Ryan's, and nobody could answer them.
const SAYS = 'The line for Ryan says "route card lines", so its number covers only lines someone can see.';
const APPROVED = '* **Why only those cards:** Ryan approved dropping the sentence "when a row already gives its hours" ([CIV-1199](https://linear.app/x), November 14).';
const PICKED = 'On CIV-5966 (December 15) Ryan was asked about a list row reading "Irregular" and picked "2 and next".';
const DRAFT = '**Ryan\'s line, with both numbers from the final recount:** "About \\[N\\] route card lines now say both."';
const REAL = 'Ryan, 2026-12-21: "name both times"';

const record = (...comments: string[]): AskRecord => newRecord(
  { id: 'CIV-1', title: 'A card', description: 'No words here.', comments: comments.map((body, i) => ({ body, createdAt: `2026-12-2${i}T00:00:00Z` })) },
  { name: 'fix/x', commit: 'abcdef1234', patch: 'p' }, '2026-12-27');
const answered = (r: AskRecord): AskRecord => ({ ...r, noDifferences: true, steps: STEPS.map(step => ({ step, saw: 'done' })), quotes: r.quotes.map(q => ({ ...q, result: 'PASS', saw: 'seen' })) });
const problems = (r: AskRecord) => recordProblems(r, 'p', () => true);

describe('only words given as Ryan\'s are his (CIV-7687)', () => {
  it('a line for him that says something is our draft', () => {
    expect(ryanQuotes(SAYS)).toEqual([]);
    expect(readHisWords(SAYS).others.map(o => [o.why, o.settled])).toEqual([[WHY_OURS, true]]);
  });
  it('"Ryan\'s line, <a note>:" isn\'t taken as his, and the reviewer decides, since it can be', () => {
    for (const line of [DRAFT, '**Ryan\'s line, replacing the earlier ones (adjust it if the 300 comes out):** "The TTC\'s file cuts some trips."', 'Ryan\'s line, on the map: "make it thicker"']) {
      expect(ryanQuotes(line), line).toEqual([]);
      expect(readHisWords(line).others.map(o => [o.why, o.settled]), line).toEqual([[WHY_MAYBE_OURS, false]]);
    }
  });
  it('a phrase that is settled in one sentence and doubtful in another is left to the reviewer', () => {
    for (const text of [`${SAYS}\nRyan approved dropping "route card lines".`, `Ryan approved dropping "route card lines".\n${SAYS}`]) expect(readHisWords(text).others.map(o => o.settled), text).toEqual([false]);
  });
  it('a phrase after his name that nothing gives as his is left to the reviewer, with its sentence', () => {
    expect(ryanQuotes(APPROVED)).toEqual([]);
    expect(readHisWords(APPROVED).others).toEqual([{ words: 'when a row already gives its hours', sentence: APPROVED, why: WHY_UNCLEAR, settled: false }]);
  });
  it('asked about "x" and picked "y": y is his and x isn\'t', () => {
    expect(ryanQuotes(PICKED)).toEqual(['2 and next']);
    expect(readHisWords(PICKED).others.map(o => o.words)).toEqual(['Irregular']);
  });
  it('real quotes of his stay his', () => {
    const kept: Array<[string, string]> = [
      [REAL, 'name both times'], ['Ryan\'s note on line colour: "make it thicker"', 'make it thicker'], ['Ryan picked "Say the trips".', 'Say the trips'],
      ['On 2026-11-24 Ryan picked "at least 4 trips" (CIV-1).', 'at least 4 trips'], ['Ryan said of another route, "I can barely tell".', 'I can barely tell'],
      ['No question for Ryan: this follows his Dec 7 rule (CIV-4165, "counting only full trips")', 'counting only full trips'], ['**Ryan\'s Dec 9 words** ("3 or more buses")', '3 or more buses'],
      ['**Ryan, December 24:** first "Do we need the More link"', 'Do we need the More link'], ['Asked Ryan, who picked "1".', '1'],
      ['Ryan\'s line, and he answered: "make it shorter"', 'make it shorter'],
    ];
    for (const [line, words] of kept) expect(ryanQuotes(line), line).toEqual([words]);
  });
  it('words given as his in one place are his, whatever another sentence does with them', () => {
    const both = readHisWords('Ryan approved dropping the sentence "keep both".\nRyan: "keep both"');
    expect(both.his.map(q => q.words)).toEqual(['keep both']);
    expect(both.others).toEqual([]);
  });
});

describe('a phrase that isn\'t taken leaves a trace, and a real quote can\'t leave that way (CIV-7687)', () => {
  it('the record and the brief say where each came from and why', () => {
    const r = record(REAL, SAYS, APPROVED);
    expect(r.quotes.map(q => [q.words, q.sentence])).toEqual([['name both times', REAL]]);
    expect(r.notTaken!.map(q => [q.words, q.his, q.from])).toEqual([['route card lines', false, 'comment of 2026-12-21'], ['when a row already gives its hours', null, 'comment of 2026-12-22']]);
    const brief = briefOf(r, 'f.json', 0);
    for (const words of [`Read in: ${REAL}`, `Read in: ${SAYS}`, WHY_OURS, 'You decide.']) expect(brief).toContain(words);
  });
  it('an open one needs an answer and a reason, and both go on the Linear comment', () => {
    const r = answered(record(REAL, APPROVED));
    expect(problems(r)).toEqual(['not decided whether these are his words: "when a row already gives its hours"']);
    r.notTaken![0].his = false;
    expect(problems(r)).toEqual(['"when a row already gives its hours" is marked as not his without saying why']);
    r.notTaken![0].because = 'Strategy\'s words, about CIV-1199';
    expect(problems(r)).toEqual([]);
    expect(recordComment(r)).toContain('Not taken as Ryan\'s words: "when a row already gives its hours" (comment of 2026-12-21). Strategy\'s words, about CIV-1199.');
  });
  it('one found to be his has to be judged like any other, also where the script was sure it wasn\'t', () => {
    for (const line of [APPROVED, SAYS]) {
      const r = answered(record(REAL, line)), { words, from } = r.notTaken![0];
      r.notTaken![0].his = true;
      expect(problems(r)).toEqual([`"${words}" was found to be his, but isn't among the quotes`]);
      r.quotes.push({ words, from, result: 'FAIL', saw: 'gone' });
      expect(problems(r)).toEqual([`not met: "${words}" (gone)`]);
    }
  });
  it('his words about another item can be set aside only where their own sentence names it, with a reason', () => {
    const r = answered(record(REAL, PICKED));
    Object.assign(r.notTaken![0], { his: false, because: 'a card label' });
    const about = (words: string, item: string, saw: string) => problems({ ...r, quotes: r.quotes.map(q => q.words === words ? { ...q, result: null, about: item, saw } : q) });
    expect(about('2 and next', 'CIV-5966', 'a list row there')).toEqual([]);
    expect(about('2 and next', 'CIV-5966', '')[0]).toContain('doesn\'t say why');
    expect(about('2 and next', 'CIV-7', 'x')[0]).toContain('doesn\'t name that item');
    expect(about('name both times', 'CIV-5966', 'x')[0]).toContain('doesn\'t name that item');
    expect(problems({ ...r, quotes: r.quotes.map(q => ({ ...q, result: 'FAIL', about: 'CIV-5966' })) })).toHaveLength(2);
    expect(recordComment({ ...r, quotes: [{ ...r.quotes[1], result: null, about: 'CIV-5966', saw: 'A list row there' }] })).toContain('Ryan\'s words about CIV-5966, not this item. A list row there');
  });
  it('words given as his twice, or in a sentence that names this item too, can\'t be set aside (Strategy2\'s read)', () => {
    const aside = (...lines: string[]) => {
      const r = answered(record(...lines));
      return problems({ ...r, notTaken: r.notTaken!.map(n => ({ ...n, his: false, because: 'a label' })), quotes: r.quotes.map(q => ({ ...q, result: null, about: 'CIV-5966' })) });
    };
    expect(aside(PICKED)).toEqual([]);
    expect(aside(PICKED, 'Ryan: "2 and next"')[0]).toContain('doesn\'t name that item');
    expect(aside(PICKED, 'Ryan: "2 And Next"')[0]).toContain('doesn\'t name that item');
    expect(aside('Ryan, on CIV-5966 and CIV-1: "name both"')[0]).toContain('names this item too');
  });
  it('words the reviewer found to be his can be set aside too, where every sentence with them names that item (CIV-7858)', () => {
    const BAR = '* **It counts against** `stop_frequency` **going public.** Ryan\'s bar on [CIV-7364](https://linear.app/x/issue/CIV-7364/y) is "no unfixed fault that overstates service", and the MCP gives the same wrong line.';
    const MEANT = 'On December 15 Ryan took it off Studio\'s Live card ("i meant 2", one table only, [CIV-5473](https://linear.app/x/issue/CIV-5473/y)), but not out of the MCP.';
    const aside = (words: string, about: string, lines: string[], { his = true, saw = 'It asks nothing of this card.' }: { his?: boolean | null; saw?: string } = {}) => {
      const r = answered(record(REAL, ...lines));
      expect(r.notTaken!.map(n => n.words)).toContain(words);
      return problems({ ...r, notTaken: r.notTaken!.map(n => n.words === words ? { ...n, his, because: 'Strategy says so' } : { ...n, his: false, because: 'a label' }),
        quotes: [...r.quotes, { words, from: 'a comment', result: null, about, saw }] });
    };
    const bar = (more: string[] = [], options = {}) => aside('no unfixed fault that overstates service', 'CIV-7364', [BAR, ...more], options);
    expect(bar()).toEqual([]);
    expect(aside('i meant 2', 'CIV-5473', [MEANT])).toEqual([]);
    expect(bar(['On CIV-7364, "no unfixed fault that overstates service" is the bar.'])).toEqual([]);
    // A second sentence that names this item, one that names none (with and without quotation marks), and one that runs over two lines.
    expect(bar(['On CIV-7364 and CIV-1, "no unfixed fault that overstates service" is the bar.'])[0]).toContain('names this item too');
    for (const more of ['The bar here is "no unfixed fault that overstates service".', 'We need no unfixed fault that **overstates** service here. CIV-7364 has more.', 'On CIV-7364 we need no unfixed fault\nthat overstates service here.'])
      expect(bar([more])[0]).toContain('doesn\'t name that item');
    expect(aside('no unfixed fault that overstates service', 'CIV-7', [BAR])[0]).toContain('doesn\'t name that item');
    expect(bar([], { saw: ' ' })[0]).toContain('doesn\'t say why');
    for (const his of [null, false]) expect(bar([], { his }).join()).toContain('is marked as about CIV-7364, but a sentence');
  });
  it('a phrase on both lists is refused, so its FAIL can\'t be passed over (Strategy2\'s read)', () => {
    for (const line of [SAYS, 'A chat claimed Ryan said "drop it".']) {
      const r = answered(record(REAL, line)), { words, from } = r.notTaken![0];
      r.quotes.push({ words, from, result: 'FAIL', saw: 'gone' });
      expect(problems(r)).toEqual([expect.stringContaining('both among the quotes'), `not met: "${words}" (gone)`]);
    }
    const before = answered(record(REAL, 'A chat claimed Ryan said "drop it".'));
    before.quotes.push({ words: 'drop it', from: 'comment', result: 'FAIL', saw: 'gone' });
    delete before.notTaken;
    expect(problems(before)).toEqual(['not met: "drop it" (gone)']);
    expect(problems(rereadRecord(before))).toEqual(['not met: "drop it" (gone)']);
  });
  it('a real quote moved to the list, or a phrase taken off it, is refused', () => {
    const moved = answered(record(REAL, 'Ryan: "and the map"'));
    const gone = moved.quotes.pop()!;
    moved.notTaken!.push({ words: gone.words, from: gone.from, sentence: '', why: WHY_UNCLEAR, his: false, because: 'not his' });
    expect(problems(moved)).toEqual(['his words are missing from the check: "and the map"', '"and the map" is listed as not his, but the item gives it as his words']);
    const r = answered(record(REAL, APPROVED));
    expect(problems({ ...r, notTaken: [] })[0]).toContain('no longer says why');
    expect(problems({ ...r, notTaken: undefined })[0]).toContain('doesn\'t say whether it is his');
  });
});

describe('records made before the second list (CIV-7687)', () => {
  const old = (result: 'PASS' | 'FAIL' | null): AskRecord => {
    const r = answered(record(REAL, SAYS, APPROVED, PICKED));
    for (const words of ['route card lines', 'when a row already gives its hours', 'Irregular']) r.quotes.push({ words, from: 'comment', result, saw: result ? 'seen' : '' });
    r.quotes = r.quotes.filter(q => q.words !== '2 and next');
    delete r.notTaken;
    return r;
  };
  it('a finished one still passes', () => expect(problems(old('PASS'))).toEqual([]));
  it('one with empty phrases still stops, and reading it again moves them over and keeps every answer', () => {
    expect(problems(old(null))).toEqual(['not judged: "when a row already gives its hours"', 'not judged: "Irregular"']);
    const again = rereadRecord(old(null));
    expect(again.quotes.map(q => [q.words, q.result])).toEqual([['name both times', 'PASS'], ['2 and next', null]]);
    expect(again.notTaken!.map(q => [q.words, q.his])).toEqual([['route card lines', false], ['when a row already gives its hours', null], ['Irregular', null]]);
    expect(again.steps).toEqual(old(null).steps);
  });
  it('a note on an empty phrase goes with it', () => {
    const noted = old(null);
    noted.quotes = noted.quotes.map(q => q.result ? q : { ...q, saw: 'not his words' });
    expect(rereadRecord(noted).notTaken!.map(q => q.because)).toEqual(Array(3).fill(expect.stringContaining('not his words')));
  });
  it('reading again never drops a FAIL', () => {
    const again = rereadRecord(old('FAIL'));
    expect(problems(again)).toEqual(expect.arrayContaining(['not met: "when a row already gives its hours" (seen)', 'not met: "Irregular" (seen)']));
    expect(again.notTaken![0]).toMatchObject({ words: 'route card lines', because: expect.stringContaining('judged FAIL') });
  });
});
