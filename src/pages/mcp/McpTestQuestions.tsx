import { useState } from 'react';
import DataTable from '../../components/ui/DataTable';
import MenuButton from '../../components/ui/MenuButton';
import ScrollX from '../../components/ui/ScrollX';
import SearchBox from '../../components/ui/SearchBox';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import type { McpTestTally } from '../../../shared/mcpTestTally';
import {
  QUESTION_DATE_DEFAULT, QUESTION_DATE_WINDOWS, QUESTION_RESULT_DEFAULT, QUESTION_RESULTS,
  inDateWindow, matchesResult, type QuestionDateWindow, type QuestionResult,
} from '../../../shared/mcpQuestionFilters';
import { NO_SEARCH_MATCHES, SHOW_MORE_RESULTS_LABEL } from '../../../shared/noticeCopy';
import { MCP_RECENT_QUESTIONS_SHOWN } from '../../../shared/rules/limits';
import Pill from '../../components/ui/Pill';
import { questionColumnsFor, questionMatches, questionsHaveCost, questionTableRows } from '../mcpTestColumns';
import { ACTION_PILL, PARAGRAPH } from './mcpShared';

const F = C.questions.filters;
/**
 * Every test question and how it did, under the link questions on the Questions page (CIV-6891, Ryan, of it on Testing: "it
 * looks ugly and is inconvenient on a analytics page and we have a questions pag for mcp so idgi"; this replaces CIV-5979's
 * move to Testing). It has its own filters (CIV-5772: date, result, search) and opens on the first few, most failed first,
 * with the rest one click away (Ryan, CIV-5772: "the questions go on forever").
 */
export function TestQuestions({ tally }: { tally: Pick<McpTestTally, 'questions'> }) {
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<QuestionDateWindow>(QUESTION_DATE_DEFAULT);
  const [result, setResult] = useState<QuestionResult>(QUESTION_RESULT_DEFAULT);
  const [all, setAll] = useState(false);
  const rows = questionTableRows(tally.questions).filter(r => questionMatches(r, search) && matchesResult(r, result) && inDateWindow(r.lastAsked, date));
  const more = !all && rows.length > MCP_RECENT_QUESTIONS_SHOWN;
  // By the whole tally, not the filtered rows, so the columns stay put as the filters change.
  const allColumns = questionColumnsFor(tally.questions);
  // While only the first rows show, no header sorts them: it would order those few, not every question.
  const columns = more ? allColumns.map(c => ({ ...c, sortable: false })) : allColumns;
  return (
    <>
      <p className={PARAGRAPH}>{C.questions.intro(questionsHaveCost(tally.questions))}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <MenuButton label={F.date[date]} value={date} onChange={setDate} options={QUESTION_DATE_WINDOWS.map(w => ({ key: w.key, label: F.date[w.key] }))} />
        <MenuButton label={F.result[result]} value={result} onChange={setResult} options={QUESTION_RESULTS.map(r => ({ key: r, label: F.result[r] }))} />
        <SearchBox value={search} onChange={setSearch} placeholder={C.questions.search} />
      </div>
      {rows.length
        ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={columns} rows={more ? rows.slice(0, MCP_RECENT_QUESTIONS_SHOWN) : rows} rowKey={r => r.id} caption={C.questions.testsHeading} /></ScrollX></div>
        : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
      {more && <p className="mt-3"><Pill {...ACTION_PILL} onClick={() => setAll(true)}>{SHOW_MORE_RESULTS_LABEL}</Pill></p>}
    </>
  );
}
