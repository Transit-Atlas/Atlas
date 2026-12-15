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
import { questionColumns, questionMatches, questionTableRows } from '../mcpTestColumns';
import { ACTION_PILL, PARAGRAPH } from './mcpShared';

const F = C.questions.filters;
/** While only the first rows show, no header sorts them: it would order those few, not every question. */
const UNSORTED_COLUMNS = questionColumns.map(c => ({ ...c, sortable: false }));

/**
 * CIV-5979 (Ryan, of the Test Questions table on the Questions page: "should this rlly be in this part or no", picked 1): every
 * test question and how it did, on the Testing page with the rounds; the Questions page keeps what people asked through links.
 * Its filters came with it (CIV-5772: date, result, search). It opens on the first few, most failed first, with the rest one
 * click away, so Calls and Usage below stay in reach (Ryan, CIV-5772: "the questions go on forever").
 */
export function TestQuestions({ tally }: { tally: Pick<McpTestTally, 'questions'> | null }) {
  const [search, setSearch] = useState('');
  const [date, setDate] = useState<QuestionDateWindow>(QUESTION_DATE_DEFAULT);
  const [result, setResult] = useState<QuestionResult>(QUESTION_RESULT_DEFAULT);
  const [all, setAll] = useState(false);
  if (!tally) return null;
  const rows = questionTableRows(tally.questions).filter(r => questionMatches(r, search) && matchesResult(r, result) && inDateWindow(r.lastAsked, date));
  const more = !all && rows.length > MCP_RECENT_QUESTIONS_SHOWN;
  return (
    <>
      <p className={PARAGRAPH}>{C.questions.intro}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <MenuButton label={F.date[date]} value={date} onChange={setDate} options={QUESTION_DATE_WINDOWS.map(w => ({ key: w.key, label: F.date[w.key] }))} />
        <MenuButton label={F.result[result]} value={result} onChange={setResult} options={QUESTION_RESULTS.map(r => ({ key: r, label: F.result[r] }))} />
        <SearchBox value={search} onChange={setSearch} placeholder={C.questions.search} />
      </div>
      {rows.length
        ? <div className="mt-4"><ScrollX><DataTable layout="page" columns={more ? UNSORTED_COLUMNS : questionColumns} rows={more ? rows.slice(0, MCP_RECENT_QUESTIONS_SHOWN) : rows} rowKey={r => r.id} caption={C.questions.testsHeading} /></ScrollX></div>
        : <p className={PARAGRAPH}>{NO_SEARCH_MATCHES}</p>}
      {more && <p className="mt-3"><Pill {...ACTION_PILL} onClick={() => setAll(true)}>{SHOW_MORE_RESULTS_LABEL}</Pill></p>}
    </>
  );
}
