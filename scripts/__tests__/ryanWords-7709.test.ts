import { describe, expect, it } from 'vitest';
import { briefOf, newRecord, recordProblems, rereadRecord, STEPS, type AskRecord } from '../ops/askCheck';
import { aloneProblems, hashOf, type ShortRecord } from '../ops/askCheckShort';
import { ryanQuotes } from '../ops/ryanWords';
import { readMissedWords, WHY_PICK } from '../ops/ryanWordsMissed';

// CIV-7709: these forms were passed over without a word, so a branch could merge with something Ryan asked for unchecked.
const FORMS: Array<[string, string, string[]]> = [
  ['over two lines', 'Ryan: "make the line\nthicker please"', ['make the line thicker please']],
  ['on the next line', 'Ryan, December 21:\n"make it thicker"', ['make it thicker']],
  ['in a block quote', 'Ryan said:\n\n> make it thicker', ['make it thicker']],
  ['in a list (CIV-6677)', 'Ryan, 2026-12-21, three points on the "By Day" chart:\n\n1. On the hover line "Dec 15": "This could be cleaned up"\n2. "make this chart taller"', ['This could be cleaned up', 'make this chart taller']],
  ['after "His words:" (CIV-6137)', '**Ryan rejected hiding it.** His words:\n- "why would we hide it"\n- "Every trip runs to here"', ['why would we hide it', 'Every trip runs to here']],
  ['single marks', "Ryan: 'don't hide it'", ["don't hide it"]],
  ['curly single marks', 'Ryan said ‘make it thicker’', ['make it thicker']],
  ['no marks', 'Ryan, December 21: make it thicker', ['make it thicker']],
  ['said, no marks', 'Ryan asked for the thicker line.', ['Ryan asked for the thicker line.']],
  ['a doubled mark (CIV-6082)', 'Ryan, 2026-12-15, on "No live data": ""no live data is too mant words tho"', ['no live data is too mant words tho']],
  ['a bare pick', 'Ryan picked 1.', ['Ryan picked 1.']],
  ['a bare pick, by "he" (CIV-6894)', 'Ryan saw the menu.\n\nHe picked 1, with these headings:', ['He picked 1, with these headings:']],
  ['a bare option', 'Ryan, 2026-12-20, through Questions: he picked option 2 for the card.', ['Ryan, 2026-12-20, through Questions: he picked option 2 for the card.']],
  ['he said', 'Ryan looked at it. He said "make it thicker".', ['make it thicker']],
  ['he saw and asked (CIV-6891)', 'Ryan: "ok"\n\nOn Dec 15 he saw this table and asked "should this be here"', ['should this be here']],
  ['his follow-up (CIV-6431)', 'Ryan picked it.\n\nHis follow-up, "do we mark them", is another item.', ['do we mark them']],
  ['two quotes, the second further on', 'Ryan said "thicker" by day and "thinner" at night.', ['thinner']],
  ['earlier the same day (CIV-6048)', 'Ryan, December 15: "bring more parity". Earlier the same day: "and they were not".', ['and they were not']],
  ['two picks of the same number', 'Card colour: Ryan picked 1 for the thicker line.\n\nLabel: Ryan picked 1 for no label.', ['Card colour: Ryan picked 1 for the thicker line.', 'Label: Ryan picked 1 for no label.']],
  ['the same bare pick under two headings', 'Card colour:\nRyan picked 1.\n\nLabel:\nRyan picked 1.\n\nLabel:\nRyan picked 1.', ['Ryan picked 1.', 'Ryan picked 1. (said again, under "Label:")', 'Ryan picked 1. (said again, under "Label:", 2)']],
  ['an answer as Questions writes it up (CIV-7064)', "**Ryan's answer (Questions chat, Dec 25): 1, the faded lines ship now.**", ["Ryan's answer (Questions chat, Dec 25): 1, the faded lines ship now."]],
  ['an answer on the next line', "Ryan's answer (Questions chat, Dec. 25):\n1, the faded lines ship now.", ['1, the faded lines ship now.']],
  ['a pick made in a window (CIV-6677)', 'Pick B: Ryan picked option 2 in the Questions window (2026-12-21): make the chart twice as tall.', ['Pick B: Ryan picked option 2 in the Questions window (2026-12-21): make the chart twice as tall.']],
];
const record = (...comments: string[]): AskRecord => newRecord(
  { id: 'CIV-1', title: 'A card', description: 'No words here.', comments: comments.map((body, i) => ({ body, createdAt: `2026-12-2${i}T00:00:00Z` })) },
  { name: 'fix/x', commit: 'abcdef1234', patch: 'p' }, '2026-12-27');
const answered = (r: AskRecord): AskRecord => ({ ...r, noDifferences: true, steps: STEPS.map(step => ({ step, saw: 'done' })), quotes: r.quotes.map(q => ({ ...q, result: 'PASS', saw: 'seen' })) });
const problems = (r: AskRecord) => recordProblems(r, 'p', () => true);

describe('words of his in a form the first reader misses (CIV-7709)', () => {
  it.each(FORMS)('%s', (_name, text, words) => {
    const found = readMissedWords(text).map(q => q.words);
    for (const w of words) { expect(found, text).toContain(w); expect(ryanQuotes(text), text).not.toContain(w); }
  });
  it.each(FORMS)('%s: the reviewer has to say whose they are before the check is complete', (_name, text, words) => {
    const r = answered(record(text));
    for (const w of words) {
      expect(problems(r)).toContain(`not decided whether these are his words: "${w}"`);
      expect(briefOf(r, 'f.json', 0)).toContain(`"${w}"`);
    }
    // None can be taken off the list without a word.
    expect(problems({ ...r, notTaken: r.notTaken!.filter(q => !words.includes(q.words)) }).join()).toContain('no longer says why');
    for (const q of r.notTaken!) { q.his = false; q.because = 'a label'; }
    expect(problems(r)).toEqual([]);
  });
  it('a bare pick found to be his has to be judged, with the option it stands for to go on', () => {
    const r = answered(record('Ryan picked 1.'));
    expect(r.notTaken!.map(q => q.why)).toEqual([WHY_PICK]);
    r.notTaken![0].his = true;
    expect(problems(r)).toEqual(['"Ryan picked 1." was found to be his, but isn\'t among the quotes']);
    r.quotes.push({ words: 'Ryan picked 1.', from: 'comment', result: 'FAIL', saw: 'not built' });
    expect(problems(r)).toEqual(['not met: "Ryan picked 1." (not built)']);
  });
  it('"he" in a comment that doesn\'t name him is still Ryan', () => expect(record('Ryan: "ok"', 'He said "make it thicker".').notTaken!.map(q => [q.words, q.from])).toEqual([['make it thicker', 'comment of 2026-12-21']]));
  it('each passage names the comment it stands in', () => expect(record('Card:\nRyan picked 1.', 'Ryan: "make the line\nthicker"', 'Label:\nRyan picked 1.').notTaken!.map(q => q.from)).toEqual(['comment of 2026-12-20', 'comment of 2026-12-21', 'comment of 2026-12-22']));
  it('a bare pick can\'t settle a difference without the option it stands for', () => {
    const r = answered(record('Ryan picked 1.'));
    Object.assign(r.notTaken![0], { his: true }); r.quotes.push({ words: 'Ryan picked 1.', from: 'comment', result: 'PASS', saw: 'seen' });
    r.noDifferences = false; r.differences = [{ what: 'no label', outcome: { ryan: 'Ryan picked 1.' } }];
    expect(problems(r).join()).toContain('rests on "Ryan picked 1." alone');
  });
  it('our own lines and mentions of him aren\'t listed', () => {
    const ours = ['**For Ryan, once it\'s live:** "The card says \'3 trips\'."', '**Ryan\'s line:** "The map follows \'More filters\'."', 'Draft question for Ryan (not asked yet):\n> Should it read them there?', 'It is the build Ryan approved.',
      'No pick needed unless Ryan wants another.', 'Ryan is told in one line.', '**Strategy verdict** on Ryan\'s "count atlas only":\n1. Atlas-only is right.', 'Ryan picked "1 and next": say the trips. He picked 1.', 'Ryan: "a 6" sign"', 'He said "x".', 'I read Ryan\'s pick and the settled rules. This corrects one thing: the count.',
      '**Strategy\'s draft (not Ryan\'s words):**\n> May we update it?'];
    for (const text of ours) expect(readMissedWords(text).map(q => q.words), text).toEqual([]);
  });
});

describe('a record made before these forms were read (CIV-7709)', () => {
  const old = () => { const r = answered(record('Ryan: "ok"', 'Ryan picked 1.')); r.notTaken = []; delete r.reads; return r; };
  it('still passes when it is finished', () => expect(problems(old())).toEqual([]));
  it('read again, it lists them and keeps every answer', () => {
    const again = rereadRecord(old());
    expect(again.quotes.map(q => [q.words, q.result])).toEqual([['ok', 'PASS']]);
    expect(problems(again)).toEqual(['not decided whether these are his words: "Ryan picked 1."']);
  });
});

describe('the status of a finished item whose branch is gone (CIV-7709)', () => {
  const short = (r: AskRecord, over: object) => ({ item: 'CIV-1', first: { commit: r.commit, at: r.at, hash: hashOf(r) }, branch: 'fix/x', commit: 'b', patch: 'q', lines: ['+x'], reaches: [], kind: 'wording', sameWorkings: true, result: 'PASS', saw: 'seen', differences: [], noDifferences: true, fullReview: '', ...over }) as unknown as ShortRecord;
  it('is read from its records alone, the second review included', () => {
    const r = answered(record('Ryan: "ok"'));
    expect(aloneProblems(r, null, () => true).problems).toEqual([]);
    expect(aloneProblems(r, short(r, {}), () => true).problems).toEqual([]);
    expect(aloneProblems(r, short(r, { result: 'FAIL', saw: 'gone' }), () => true).problems).toEqual(['the second review failed: gone']);
    r.quotes[0].result = null;
    expect(aloneProblems(r, null, () => true).problems).toEqual(['not judged: "ok"']);
  });
});
