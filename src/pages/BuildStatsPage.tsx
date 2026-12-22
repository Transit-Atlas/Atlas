import { useEffect } from 'react';
import DocsPageLayout from '../components/ui/DocsPageLayout';
import PageSection, { PageTable, PAGE_LEAD } from '../components/ui/PageSection';
import { PageTitle } from '../components/ui/PageTitle';
import FigureTile, { FigureGrid, type SparkDay } from '../components/ui/FigureTile';
import { SPARKLINE_CARD_HEIGHT } from '../components/Interval/HeadwaySparkline';
import DataTable, { type DataTableColumn } from '../components/ui/DataTable';
import { useFetchJson } from '../hooks/useFetchJson';
import { tabTitle } from '../../shared/pageNames';
import { compactCountShort, compactCountText, countText, decimalText, percentText, usdShortText, usdText } from '../../shared/numberText';
import { BRANCH_STACK_COLORS } from '../../shared/rules/colours';
import { shiftDay } from '../../shared/mcpTesters';
import { figuresUpdatedLine, monthDay, recentDateTimeText, shortDate } from '../../shared/dateText';
import { addTokens, buildStatsStale, chatFamily, BUILD_STATS_DEV_URL, BUILD_STATS_COPY as C, BUILD_STATS_JOIN_GAP_MINUTES as GAP, BUILD_STATS_TOOLS, NO_TOKENS, sumBy, tokenTotal, toolsByUse, type BuildStatsResponse, type BuildStatsTool, type TokenCounts } from '../../shared/buildStats';

/**
 * CIV-5812: the internal Build stats page. First pass (Ryan asked for tokens first): AI tokens from the chats' logs on this
 * Mac, read by local-api each time the page opens, so it never needs a manual step.
 */
const SECTIONS = [
  { id: 'build-overview', label: C.nav.overview },
  { id: 'build-daily', label: C.nav.daily },
  { id: 'build-chats', label: C.nav.chats },
] as const;

/** Each day from `first` to `last`, inclusive (YYYY-MM-DD). */
function everyDay(first: string, last: string): string[] {
  const out: string[] = [];
  for (let d = first; d <= last; d = shiftDay(d, 1)) out.push(d);
  return out;
}

/** Hours from minutes: whole hours for a total, one decimal for a day. */
const hoursText = (minutes: number) => countText(minutes / 60);
const dayHoursText = (minutes: number) => decimalText(minutes / 60, 1);
const dayName = (date: string) => shortDate(date) ?? date;

/** CIV-5971: each tool's colour in the stacked bars, from the shared stack colours, in the tiles' order. */
/** Each tool keeps its colour, wherever its use puts it. */
const toolPart = (tool: BuildStatsTool) => ({ label: tool, color: BRANCH_STACK_COLORS[BUILD_STATS_TOOLS.indexOf(tool) % BRANCH_STACK_COLORS.length] });

interface Row { key: string; label: string; tokens: TokenCounts; /** CIV-5969: a chat under its family's row. */ sibling?: boolean }

/** Total first, then each kind of token. CIV-5969: not sortable, so each family's chats stay under it. */
function tokenColumns(first: string): DataTableColumn<Row>[] {
  const col = (key: keyof TokenCounts, header: string): DataTableColumn<Row> =>
    ({ key, header, cell: r => countText(r.tokens[key]), narrowHide: true });
  return [
    { key: 'label', header: first, rowHeader: true, cell: r => (r.sibling ? <span className="pl-4">{r.label}</span> : r.label) },
    { key: 'total', header: C.columns.total, cell: r => countText(tokenTotal(r.tokens)) },
    col('input', C.columns.input), col('cacheRead', C.columns.cacheRead), col('cacheWrite', C.columns.cacheWrite), col('output', C.columns.output),
  ];
}

/** CIV-6677 (Ryan picked 2): the "Tokens by day" bars are twice the route card's height, so days are easy to tell apart. */
const TOKEN_CHART_HEIGHT = SPARKLINE_CARD_HEIGHT * 2;

export default function BuildStatsPage() {
  const load = useFetchJson(BUILD_STATS_DEV_URL, d => d as BuildStatsResponse);
  useEffect(() => { document.title = tabTitle(C.title); }, []);
  const data = load.state === 'loading' ? null : load.data && Array.isArray(load.data.days) ? load.data : undefined;
  const byTool = data ? sumBy(data.days, d => d.tool) : new Map();
  const tools = toolsByUse(tool => tokenTotal(byTool.get(tool) ?? NO_TOKENS));
  const byDay = data ? sumBy(data.days, d => `${d.day}|${d.tool}`) : new Map();
  const byChat = data ? sumBy(data.days, d => d.chat) : new Map();
  // CIV-5971: oldest day first, each day's bar stacked by tool in the tiles' order. Every day from the first counted one (tokens
  // or work) to the last gets a bar, so the token and work sparklines cover the same days.
  const counted = [...[...byDay.keys()].map(k => k.split('|')[0]), ...(data?.work ?? []).filter(w => w.yourMinutes != null).map(w => w.day)].sort();
  const shownDays = counted.length ? everyDay(counted[0], counted[counted.length - 1]) : [];
  const tokenDays: SparkDay[] = shownDays
    .map(date => {
      const parts = tools.map(tool => tokenTotal(byDay.get(`${date}|${tool}`) ?? NO_TOKENS));
      return { date, value: parts.reduce((n, v) => n + v, 0), parts };
    });
  // CIV-6677 (Ryan picked 2): the day without its year and short figures, "Dec 15: Claude 2.8B, Muse 3.6B".
  const tokenDayText = (d: SparkDay) => C.dayTokens(monthDay(d.date) ?? d.date, tools.flatMap(tool => {
    const t: TokenCounts | undefined = byDay.get(`${d.date}|${tool}`);
    return t && tokenTotal(t) ? [C.toolTokens(tool, compactCountShort(tokenTotal(t)))] : [];
  }).join(', '));
  // CIV-5970: the counted days, oldest first (days before the oldest log have no figures).
  const workByDay = new Map((data?.work ?? []).map(w => [w.day, w]));
  const work = shownDays.map(day => workByDay.get(day) ?? { day, yourMinutes: 0, aiMinutes: 0, messages: 0, commits: 0 });
  const workTotal = (k: 'yourMinutes' | 'aiMinutes' | 'commits') => work.reduce((n, w) => n + (w[k] ?? 0), 0);
  const workSpark = (k: 'yourMinutes' | 'aiMinutes' | 'commits') => work.map(w => ({ date: w.day, value: w[k] ?? 0 }));
  // CIV-5969 (Ryan picked 1): one row per chat family (data = data + data2 + data3) with its total, sorted by total, and each of
  // its chats indented under it; a family of one chat is just that chat. Families come from the launcher's list (chatFamily).
  const families = new Map<string, Array<[string, TokenCounts]>>();
  for (const [chat, tokens] of byChat) {
    const f = chatFamily(chat, data?.launcherChats ?? []);
    (families.get(f) ?? families.set(f, []).get(f)!).push([chat, tokens]);
  }
  const byTotal = (a: [string, TokenCounts], b: [string, TokenCounts]) => tokenTotal(b[1]) - tokenTotal(a[1]);
  const chatRows: Row[] = [...families].map(([family, chats]) => [family, chats.reduce((t, [, c]) => addTokens(t, c), NO_TOKENS), chats] as const)
    .sort((a, b) => tokenTotal(b[1]) - tokenTotal(a[1]))
    .flatMap(([family, total, chats]) => chats.length === 1 && chats[0][0] === family
      ? [{ key: family, label: family, tokens: total }]
      : [{ key: `family:${family}`, label: family, tokens: total }, ...[...chats].sort(byTotal).map(([chat, tokens]) => ({ key: chat, label: chat, tokens, sibling: true }))]);
  // CIV-6070: the first counted day, read from the data, named once at the top of the page.
  const first = shownDays.length ? monthDay(shownDays[0]) ?? shownDays[0] : null;
  const allTokens = sumBy(data?.days ?? [], () => 'all').get('all') ?? NO_TOKENS;
  const rereadShare = (t: TokenCounts) => percentText(tokenTotal(t) ? t.cacheRead / tokenTotal(t) : 0);
  // CIV-6102: when the figures were counted, in the side menu (under the title on narrow screens), said once: the
  // shared "Figures as of …" words, the over-a-day-old line while buildStatsStale says so, and plain words when no reading
  // time came back at all.
  const readWhen = data ? recentDateTimeText(data.readAt) : null;
  const updatedLine = data ? (readWhen ? (buildStatsStale(data.readAt) ? C.stale(readWhen) : figuresUpdatedLine(readWhen)) : figuresUpdatedLine(null)) : undefined;
  return (
    <DocsPageLayout contents={{ title: C.title, items: data ? SECTIONS.map(s => ({ id: s.id, label: s.label })) : [], updated: updatedLine }}>
      <PageTitle>{C.title}</PageTitle>
      {updatedLine && <p data-page-updated className="mt-3 text-sm leading-6 text-[var(--text-muted)] lg:hidden">{updatedLine}</p>}
      <p className={PAGE_LEAD}>{C.lead(first)}</p>
      {data === null ? <p className={PAGE_LEAD}>{C.loading}</p>
        : !data ? <p className={PAGE_LEAD}>{C.unavailable}</p>
          : (
            <>
              <PageSection id={SECTIONS[0].id} title={SECTIONS[0].label}>
                {/* CIV-6117 (Ryan: "the tiles should all be together right"): every figure in one group, the plain tiles first and the ones with bars under them, three across. */}
                <FigureGrid tiles={[
                  <FigureTile key="total" name={C.totalTokens} value={compactCountShort(tokenTotal(allTokens))} note={C.tokens} />,
                  ...tools.map(tool => {
                    const t: TokenCounts = byTool.get(tool) ?? NO_TOKENS;
                    const total = tokenTotal(t);
                    return <FigureTile key={tool} name={tool} value={compactCountShort(total)} note={C.tokens}
                        hint={total ? C.toolHint(C.toolWhere[tool], rereadShare(t), compactCountText(t.output)) : undefined} />;
                  }),
                  <FigureTile key="messages" name={C.messages} hint={C.messagesHint} value={countText(work.reduce((n, w) => n + (w.messages ?? 0), 0))} />,
                ]} />
                <FigureGrid tiles={[
                  <FigureTile key="yourHours" name={C.yourHours} hint={C.yourHoursHint(GAP)} value={hoursText(workTotal('yourMinutes'))} sparkline={{ days: workSpark('yourMinutes'), dayText: d => C.dayHours(dayName(d.date), dayHoursText(d.value)) }} />,
                  <FigureTile key="aiHours" name={C.aiHours} hint={C.aiHoursHint(GAP)} value={hoursText(workTotal('aiMinutes'))} sparkline={{ days: workSpark('aiMinutes'), dayText: d => C.dayHours(dayName(d.date), dayHoursText(d.value)) }} />,
                  <FigureTile key="commits" name={C.commits} hint={C.commitsHint} value={countText(workTotal('commits'))} sparkline={{ days: workSpark('commits'), dayText: d => C.dayCount(dayName(d.date), d.value) }} />,
                  // CIV-6105: in this group, not the tokens one, so neither grid is left with a lone tile (figureGridColumns).
                  ...(data.apiSpend ? [<FigureTile key="apiSpend" name={C.apiSpend} hint={C.apiSpendHint(monthDay(data.apiSpend.firstDate) ?? data.apiSpend.firstDate)} value={usdShortText(data.apiSpend.totalUsd)} sparkline={{ days: shownDays.map(date => ({ date, value: data.apiSpend!.byDay?.[date] ?? 0 })), dayText: d => C.daySpend(dayName(d.date), usdText(d.value)) }} />] : []),
                ]} />
                {tokenTotal(allTokens) > 0 && (
                  <p className="mt-3 text-xs leading-5 text-[var(--text-muted)]">{C.rereadNote(rereadShare(allTokens))}</p>
                )}
              </PageSection>
              <PageSection id={SECTIONS[1].id} title={SECTIONS[1].label}>
                {/* CIV-5971 (Ryan: "this could be a stacked bar sparkline or smth"): one bar per day stacked by tool; hovering a bar names each tool's tokens. */}
                <FigureGrid tiles={[<FigureTile key="tokens" name={C.tokensByDay} sparkline={{ days: tokenDays, parts: tools.map(toolPart), dayText: tokenDayText, height: TOKEN_CHART_HEIGHT }} />]} />
                <p className="mt-2 text-xs leading-5 text-[var(--text-muted)]">{C.smallToolsNote}</p>
              </PageSection>
              <PageSection id={SECTIONS[2].id} title={SECTIONS[2].label}>
                <PageTable>
                  <DataTable layout="page" narrowFit caption={SECTIONS[2].label} columns={tokenColumns(C.columns.chat)} rows={chatRows} rowKey={r => r.key} rowMuted={r => !!r.sibling} />
                </PageTable>
              </PageSection>
            </>
          )}
    </DocsPageLayout>
  );
}
