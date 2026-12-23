import { useCallback, useEffect, useState } from 'react';
import { MISSING_VALUE } from '../../../shared/missingValue';
import { dateTimeText, recentDateTimeText, shortDate } from '../../../shared/dateText';
import { listIn, MCP_TESTERS_API_URL, MCP_CALL_TOOLS_SHOWN, type McpTester, groupCallsByQuestion, type McpQuestionCalls, type McpTesterCall } from '../../../shared/mcpTesters';
import { MCP_DOCS as C } from '../../../shared/mcpDocsCopy';
import { MCP_AGENCY_CALLS_SHOWN, MCP_LINK_KINDS, MCP_LINK_KIND_AGENCY, type McpAgencyCall, type McpLinkKind } from '../../../shared/mcpLinks';
import { mcpAnswerLines } from '../../../shared/mcpAnswerLines';
import { closeLabel } from '../../../shared/noticeCopy';
import { truncateAtWord } from '../../../shared/seoText';
import Tabs from '../../components/ui/Tabs';
import InlineList from '../../components/ui/InlineList';
import { CODE } from '../../components/ui/CodeBlock';
import DataTable, { figureColumn, type DataTableColumn } from '../../components/ui/DataTable';
import ScrollX from '../../components/ui/ScrollX';
import ExpandDialog from '../../components/ui/ExpandDialog';
import Tag from '../../components/ui/Tag';
import { EXPAND_DIALOG_NARROW_WIDTH, EXPAND_DIALOG_WIDTH } from '../../styles';
import { useFetchJson } from '../../hooks/useFetchJson';
import { useMcpFiguresReadReport } from '../McpPageLayout';
import { changeLink } from '../mcpLinkChange';
import { PARAGRAPH, kindOf } from './mcpShared';
import { LinkPermissions } from './McpLinkDialog';
import PageLoadState from '../../components/ui/PageLoadState';

/** CIV-5532: the MCP Users page's links table (a tab per kind), each link's dialog, and the Agency links' calls; split out of McpDocsPage. */

const T = C.testers;
/** The link card's call log: a compact When and a narrow Tool, so Question gets the rest. */
const CALL_WHEN_REM = 9;
const CALL_TOOL_REM = 16;
const when = (iso: string) => dateTimeText(iso) ?? MISSING_VALUE;

/** CIV-4819: tools with a failed call come first, so "+X more" never hides a failure; the rest keep their order. */
export const failedFirst = <T extends { failed: number }>(tools: readonly T[]): T[] => [...tools.filter(t => t.failed), ...tools.filter(t => !t.failed)];

export function Testers() {
  const [open, setOpen] = useState<string | null>(null);
  const [kindTab, setKindTab] = useState<McpLinkKind | null>(null);
  const [stopping, setStopping] = useState<string | null>(null);
  const [stopError, setStopError] = useState(false);
  const [reload, setReload] = useState(0);
  const refresh = () => setReload(n => n + 1);
  const [cardTab, setCardTab] = useState<'permissions' | 'calls'>('permissions');
  const closeOpen = useCallback(() => setOpen(null), []);
  // A refresh after a save keeps the table (and the open dialog) on screen while it refetches.
  const testersLoad = useFetchJson(MCP_TESTERS_API_URL, d => listIn<McpTester>(d, 'testers'), { reload, keep: true });
  // CIV-6102: tell the page when these figures were read, once they are usable.
  const readAt = testersLoad.state === 'ready' ? testersLoad.readAt : null;
  const reportReadAt = useMcpFiguresReadReport();
  useEffect(() => { if (readAt) reportReadAt(readAt); }, [readAt, reportReadAt]);
  const callsLoad = useFetchJson(open ? `${MCP_TESTERS_API_URL}?name=${encodeURIComponent(open)}` : null, d => listIn<McpTesterCall>(d, 'calls') ?? [], { reload });
  const calls = callsLoad.state === 'loading' ? null : callsLoad.data ?? [];
  const stop = async (name: string) => {
    if (!window.confirm(T.confirmStop(name))) return;
    setStopping(name); setStopError(false);
    const r = await changeLink({ action: 'stop', name });
    setStopping(null);
    if (r.ok) refresh(); else setStopError(true);
  };
  if (testersLoad.state !== 'ready') return <PageLoadState state={testersLoad.state} what="tester links" loading={T.loading} failed={T.unavailable} onRetry={testersLoad.retry} />;
  const testers = testersLoad.data;

  // CIV-4618 (Ryan: "bc we have the card open then we dont need *all* this shown in this table"): the table keeps Name, the
  // last 7 days (calls, and questions: CIV-5324) and Status; the other figures are at the top of the link's card.
  const testerColumns: DataTableColumn<McpTester>[] = [
    { key: 'name', header: T.name, rowHeader: true, className: 'font-normal', cell: t => <span className="whitespace-nowrap"><button type="button" className="whitespace-nowrap text-left underline" aria-haspopup="dialog" onClick={() => { setOpen(t.name); setCardTab('permissions'); }}>{t.name}</button>{t.automated && <Tag size="faint" className="ml-1.5">{T.automated}</Tag>}</span> },
    figureColumn({ key: 'lastWeek', header: T.lastWeek, cell: t => t.calls_7d ?? MISSING_VALUE }),
    // CIV-5324 (Ryan: "should this also say the number of questions too besides calls"): distinct question_id, the card's own figure.
    figureColumn({ key: 'questionsLastWeek', header: T.questionsLastWeek, cell: t => t.questions_7d ?? MISSING_VALUE }),
    { key: 'status', header: T.status, cell: t => (t.revoked_at ? T.revoked : T.active) },
    // CIV-4992: when the link stops working; a link with none (every link made before expiry) reads Never.
    { key: 'expires', header: T.newLink.expires, cell: t => (t.expires_at ? shortDate(t.expires_at) ?? MISSING_VALUE : T.newLink.expiryChoice(null)) },
  ];
  // CIV-4616 (Ryan, twice: "should the question not be the widest column here"): Question takes the width, When is compact.
  // CIV-4623: one row per question, with its tool calls beside it.
  const callColumns: DataTableColumn<McpQuestionCalls>[] = [
    { key: 'when', header: T.when, width: CALL_WHEN_REM, cell: c => <span className="whitespace-nowrap">{recentDateTimeText(c.at) ?? MISSING_VALUE}</span> },
    { key: 'question', header: T.question, align: 'left', grow: true, cell: c => c.question ?? T.noQuestion },
    // CIV-4616 (Ryan: "why is the tools one so skinny now idgi omfg"): each tool's name and count stay on one line, and a
    // row of several tools breaks only between them; CIV-4819 (Ryan: "first 3 actually the +x more after that"): the first
    // MCP_CALL_TOOLS_SHOWN tools, then "+X more"; Tools keeps CALL_TOOL_REM so a row takes two or three lines, not six.
    { key: 'tools', header: T.tools, align: 'left', width: CALL_TOOL_REM, cell: c => <InlineList minRem={CALL_TOOL_REM} limit={MCP_CALL_TOOLS_SHOWN} more={T.moreTools} items={failedFirst(c.tools).map(t => ({ key: t.tool, text: T.toolCount(t.tool, t.count, t.failed) }))} /> },
  ];
  // CIV-4620 (Ryan: "this could be a single table w tabs or smth too if easier/better"): one table with a tab per kind, each
  // with its count; a kind with no links has no tab. The kind is the link's own record (CIV-4237), never its name.
  // CIV-4927 (Ryan: one "Users" section; "rename Outside tester to External then put it beside Internal"): Internal, External,
  // Agency, every kind with its tab, empty or not.
  const groups = MCP_LINK_KINDS.map(kind => ({ kind, links: testers.filter(t => kindOf(t) === kind) }));
  const shown = groups.find(g => g.kind === kindTab) ?? groups.find(g => g.links.length) ?? groups[0];
  const openLink = testers.find(t => t.name === open);
  const active = shown.links.filter(t => !t.revoked_at), stopped = shown.links.filter(t => t.revoked_at);
  return (
    <>
      <p className={PARAGRAPH}>{T.intro}</p>
      <div className="mt-6">
        {/* CIV-4927 (Ryan: "also move the calls kept forever to beside here but right justified"): the kind's retention sits at the tab row's right end. */}
        <Tabs label={T.kind} value={shown.kind} onChange={setKindTab} options={groups.map(g => [g.kind, T.kindHeading(T.kinds[g.kind], g.links.length)] as const)} end={T.kindKeeps(shown.kind)} />
        {shown.links.length ? (
          <>
            {/* CIV-4890 (Ryan: "if i hover over one of the rows should it highlguthe row so its easier to see ont his mcp page only"):
                the row under the pointer lights up; -mx-2 keeps the text in line with the tint's inner space.
                Ryan, picked 1 ("this list is going to get long, fast too so maybe we grou pby active and not active"): the links
                that still work, then the stopped ones folded under "Not active". */}
            {active.length > 0 && <div className="mt-4 -mx-2"><ScrollX>
              <DataTable layout="page" alignTop rowHover columns={testerColumns} rows={active} rowKey={t => t.name} caption={T.kinds[shown.kind]} />
            </ScrollX></div>}
            {stopped.length > 0 && (
              <details className="mt-4">
                <summary className="text-sm font-bold text-[var(--text-muted)]">{T.notActive(stopped.length)}</summary>
                <div className="mt-2 -mx-2"><ScrollX>
                  <DataTable layout="page" alignTop rowHover columns={testerColumns} rows={stopped} rowKey={t => t.name} caption={T.notActive(stopped.length)} />
                </ScrollX></div>
              </details>
            )}
          </>
        ) : <p className={PARAGRAPH}>{T.noneOfKind(T.kinds[shown.kind])}</p>}
        {/* CIV-4927: the Agency links' latest calls sit under the Agency tab (was the Agency section); none while there are no Agency links. */}
        {shown.kind === MCP_LINK_KIND_AGENCY && shown.links.length > 0 && <div className="mt-8"><AgencyCalls /></div>}
      </div>
      {/* Ryan, 2026-12-05: "maybe instead of this opening in a drop down it opens in a pop up panel or smth bc this is too
          much too long idk": a link's latest questions and settings open in the shared dialog, so the table stays short. */}
      {openLink && (
        <ExpandDialog fixedSize title={openLink.name} ariaLabel={openLink.name} closeLabel={closeLabel(openLink.name)} onClose={closeOpen} width={EXPAND_DIALOG_WIDTH}>
          <div className="mt-4">
            {/* CIV-4623 (Ryan: "How are these tabs lmfao"): the shared underlined Tabs, not pills. */}
            <Tabs label={openLink.name} value={cardTab} onChange={setCardTab} options={[['permissions', T.tabs.permissions], ['calls', T.tabs.calls]] as const} />
            {cardTab === 'permissions' ? (
              // CIV-5975: the panel keeps one size on both tabs; Permissions' column stays CIV-5530's narrow width, centred inside it.
              <div className={`mx-auto ${EXPAND_DIALOG_NARROW_WIDTH}`}><LinkPermissions tester={openLink} stopping={stopping != null} onStop={() => void stop(openLink.name)} onSaved={refresh} onRenamed={to => { setOpen(to); refresh(); }} /></div>
            ) : calls === null ? <p className={PARAGRAPH}>{T.loading}</p> : !calls.length ? <p className={PARAGRAPH}>{T.noCalls}</p> : (
              // CIV-4623 (Ryan: "i dont like having to scroll here"): the card fits the window. CIV-4926: the fixed-height panel scrolls
              // this list itself, so no inner scroller takes focus (the box on Calls).
              <div className="mt-4"><ScrollX><DataTable layout="page" columns={callColumns} rows={groupCallsByQuestion(calls)} rowKey={c => c.key} caption={openLink.name} /></ScrollX></div>
            )}
          </div>
        </ExpandDialog>
      )}
      {stopError && <p className={PARAGRAPH} role="alert">{T.stopFailed}</p>}
      {/* CIV-4926 (Ryan: "i said to remove this here too"): links are made on Generate, reached from the side menu. */}
    </>
  );
}

const AG = C.agency;
/** An answer's first words, cut at a word with an ellipsis, for its collapsed row (the whole answer opens below). */
const ANSWER_PREVIEW_CHARS = 80;
const answerPreview = (text: string) => (text.length <= ANSWER_PREVIEW_CHARS ? text : `${truncateAtWord(text, ANSWER_PREVIEW_CHARS)}…`);
/** CIV-4237: the Agency links' latest calls, each with what was asked, the tool and the answer. */
function AgencyCalls() {
  const load = useFetchJson(`${MCP_TESTERS_API_URL}?agencyCalls=1`, d => listIn<McpAgencyCall>(d, 'calls'));
  if (load.state !== 'ready') return <PageLoadState state={load.state} what="agency calls" loading={T.loading} failed={T.unavailable} onRetry={load.retry} />;
  const calls = load.data;
  if (!calls.length) return <p className={PARAGRAPH}>{AG.none}</p>;
  const columns: DataTableColumn<McpAgencyCall>[] = [
    { key: 'when', header: AG.when, cell: c => when(c.at) },
    { key: 'link', header: AG.link, rowHeader: true, align: 'left', className: 'font-normal', cell: c => c.tester },
    { key: 'question', header: AG.question, align: 'left', cell: c => c.question ?? T.noQuestion },
    { key: 'tool', header: AG.tool, align: 'left', cell: c => <>{c.tool}{Number(c.ok) ? '' : ` (${T.failed})`}</> },
    { key: 'answer', header: AG.answer, align: 'left', cell: c => <details><summary className="text-xs">{answerPreview(mcpAnswerLines(c.result))}</summary><pre className={`${CODE} mt-2 max-h-80 whitespace-pre-wrap`}>{mcpAnswerLines(c.result)}</pre></details> },
  ];
  return (
    <>
      <p className={PARAGRAPH}>{AG.intro(MCP_AGENCY_CALLS_SHOWN)}</p>
      <div className="mt-4"><ScrollX><DataTable layout="page" alignTop columns={columns} rows={calls} rowKey={c => c.id} caption={C.contents.agency} /></ScrollX></div>
    </>
  );
}
