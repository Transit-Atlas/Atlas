/** CIV-8183: each tool result gets its own mark, and each tool its own result from the graded answers. */
import { describe, expect, it } from 'vitest';
import { faultsToFile, markRound, scoreTools, setMark, type GradedAnswer, type SavedAnswer } from './toolMarks';

const KNOWN = new Set(['routes_near', 'route_frequency', 'buses_needed']);
const near = (agency: string, place: string, day: string) => ({ name: 'mcp__atlas-studio__routes_near', input: { agency, place, day }, return: `{"agency":"${agency}",\n"place":"${place}",\n"routes":[\n{"route":"16","weekdayService":{"first":"4:41 AM","last":"1:36 AM (after midnight)","breaks":[]}}\n]}` });
const own = (day: string) => ({ name: 'route_frequency', input: { route: '16', day }, return: `{"route":"16",\n"day":"${day}",\n"periods":[]}` });
// The three saved results of December 25: the app asked another tool for the day, and its answer was right.
const ROUND: SavedAnswer[] = [
  { q: 6, question: 'What SEPTA buses serve Broad St & Ruscomb St on Sundays?', tools: [near('SEPTA (Philadelphia)', 'Broad St & Ruscomb St', 'Sunday'), own('Sunday')] },
  { q: 15, question: 'Is there a Halifax Transit bus to the airport on a Sunday?', tools: [near('Halifax Transit', 'Airport', 'Sunday'), own('Sunday')] },
  { q: 19, question: 'On a Saturday, which TCAT bus is the one for the airport in Ithaca?', tools: [{ name: 'ToolSearch' }, near('Tompkins Consolidated Area Transit', 'Ithaca Airport', 'Saturday')] },
  { q: 20, question: 'And on a weekday?', tools: [near('Tompkins Consolidated Area Transit', 'Ithaca Airport', 'Weekday')] },
  // It gives no figure, and says "weekday" only in a sentence.
  { q: 21, question: 'How many buses does the 50 U need on a Sunday?', tools: [{ name: 'buses_needed', input: { day: 'Sunday' }, return: '{"route":"50 U",\n"answer":"No route matches. One that runs on only one weekday may be missing."}' }] },
];

describe('a mark for each tool result', () => {
  const marks = () => markRound(ROUND, {}, KNOWN);
  it('SEPTA, Halifax and Ithaca are wrong, and everything else is not checked', () => {
    expect(Object.entries(marks()).map(([q, m]) => [q, m.results.map(r => `${r.tool} ${r.mark}`)])).toEqual([
      ['6', ['routes_near wrong', 'route_frequency null']], ['15', ['routes_near wrong', 'route_frequency null']], ['19', ['routes_near wrong']], ['20', ['routes_near null']], ['21', ['buses_needed null']],
    ]);
  });
  it('each is a fault to file though the answers were right, until it has its item', () => {
    const m = marks(), list = () => faultsToFile([{ round: 'r', marks: m, passed: () => true }]);
    expect(list()).toHaveLength(2);
    expect(list()[0]).toContain('6.1 (the answer was right)');
    for (const note of ['6.1=CIV-8100', '15.1=CIV-8100', '19.1=CIV-8100']) setMark(m, note, KNOWN);
    expect(list()).toEqual([]);
  });
  it('a grader\'s mark stays when the round is marked again, and a fault keeps its item', () => {
    const m = marks();
    for (const note of ['6=route_frequency', '6.2=wrong:it is every 20 min: see the file', '6.1=CIV-8100', '20.1=right']) setMark(m, note, KNOWN);
    const again = markRound(ROUND, m, KNOWN);
    expect(again).toEqual(m);
    expect(again[6]).toMatchObject({ figureFrom: 'route_frequency', results: [{ mark: 'wrong', item: 'CIV-8100' }, { mark: 'wrong', by: 'grader', why: 'it is every 20 min: see the file' }] });
  });
  it('the tool a question was written for is kept apart from the one its figure came from', () => {
    const m = markRound(ROUND, {}, KNOWN, q => (q === '6' ? 'routes_near' : null));
    setMark(m, '15.planned=buses_needed', KNOWN);
    expect([m[6], m[15], m[19]].map(x => [x.planned, x.figureFrom])).toEqual([['routes_near', null], ['buses_needed', null], [null, null]]);
  });
  it('refuses a note that fits nothing, and marks that belong to another asking', () => {
    for (const note of ['7.1=right', '6.9=right', '6.1=maybe', '6.1=wrong', '6=buses_needed', 'six=right', '6.planned=no_such_tool']) expect(() => setMark(marks(), note, KNOWN), note).toThrow();
    expect(() => markRound([{ ...ROUND[0], tools: [own('Sunday')] }], marks(), KNOWN)).toThrow(/asked again/);
  });
});

describe('each tool against Ryan\'s rule (CIV-7364)', () => {
  const answer = (n: number, more: Partial<GradedAnswer> = {}): GradedAnswer => ({ question: `q${n}`, date: '2026-12-25', version: '1', right: true, tool: 'routes_near', overstates: false, ...more });
  const thirty = Array.from({ length: 30 }, (_, n) => answer(n)), score = (answers: GradedAnswer[], today = '2027-01-01') => scoreTools(answers, ['routes_near'], today)[0];
  const wrong = (n: number, more: Partial<GradedAnswer> = {}) => answer(n, { right: false, ...more });
  it('30 answers, 9 in 10 right, and none that overstates', () => {
    expect(score(thirty).result).toMatch(/^ready/);
    expect(score(thirty.slice(1)).result).toBe('not enough answers');
    expect(score([...thirty.slice(3), wrong(0), wrong(1), wrong(2)])).toMatchObject({ counted: 30, right: 27, result: expect.stringMatching(/^ready/) });
    expect(score([...thirty.slice(4), wrong(0), wrong(1), wrong(2), wrong(3)]).result).toBe('not ready');
    expect(score([...thirty.slice(1), wrong(0, { overstates: true })])).toMatchObject({ right: 29, overstating: ['q0'], result: 'not ready' });
  });
  it('a question counts once on a version, wrong if any app got it wrong, and again on a new one', () => {
    expect(score([answer(1), answer(1, { question: 'Q1 ' })])).toMatchObject({ counted: 1, right: 1 });
    for (const pair of [[answer(1), wrong(1)], [wrong(1), answer(1)]]) expect(score(pair)).toMatchObject({ counted: 1, right: 0 });
    expect(score([answer(1), answer(1, { version: '2', date: '2026-12-26' })])).toMatchObject({ counted: 2, right: 2 });
  });
  it('a newer version\'s answer replaces a wrong one', () => {
    expect(score([wrong(1, { overstates: true }), answer(1, { version: '2', date: '2026-12-26' })])).toMatchObject({ counted: 1, right: 1, overstating: [] });
    expect(score([answer(1), wrong(1, { version: '2', date: '2026-12-26' })])).toMatchObject({ counted: 2, right: 1 });
  });
  it('leaves out answers over three months old, and those nobody can credit to a tool', () => {
    expect(score([answer(1), answer(2, { date: '2026-09-30' }), answer(3, { tool: null })])).toMatchObject({ counted: 1 });
  });
  it('a wrong answer counts against the tool its figure came from, though another app got it right with another', () => {
    const [a, b] = scoreTools([answer(1), wrong(1, { tool: 'buses_needed' })], ['routes_near', 'buses_needed'], '2027-01-01');
    expect([a.counted, b.counted, b.right]).toEqual([0, 1, 0]);
  });
});
