#!/usr/bin/env python3
"""CIV-3199 (Ryan, 2026-12-10, picked 1): the weekly AI question-bank run, started by .github/workflows/mcp-bank-weekly.yml.

  python3 mcp/weekly-bank.py run --out <dir> [--n 38] [--model sonnet] [--grader-model sonnet]
  python3 mcp/weekly-bank.py trend --summary <dir>/summary.json --history <history.json>

run    asks the Core 12 plus --n questions drawn from QUESTIONS.md (draw-round.ts), each in a fresh Claude chat with only
       Atlas Studio connected, then has a second Claude call grade each answer against the row's "must include" and the
       rules every good answer follows. The hosted MCP is asked when ATLAS_MCP_TESTS_LINK is set (a tester link, never
       printed or logged), else this checkout's local server on the live release, which has no private Live recordings
       (the summary says so). Writes <dir>/log.jsonl (per question: the question, every tool call with its arguments and
       raw answer, the final answer, the verdict and why; Ryan, 2026-11-28: "log all the questions and answers") and
       <dir>/summary.json. These grades are a trend check only; the 300-question tally stays graded by hand (score-round.ts).
trend  compares the summary with earlier weeks' (history.json: a list of summaries, oldest first) and prints JSON
       {"drop": bool, "why": str, "markdown": str}: a drop is a score 5 or more points under the median of the last 4
       weeks, or any Core 12 question failing.
"""
import argparse, json, os, re, statistics, subprocess, sys, tempfile, time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
# CIV-4572: the bank lives in Atlas-Internal (CI checks it out and sets ATLAS_INTERNAL_DIR; scripts/lib/atlasInternal.ts).
INTERNAL = Path(os.environ.get('ATLAS_INTERNAL_DIR') or Path.home() / 'Developer/Code/Platforms/Atlas-Internal')
QUESTIONS = INTERNAL / 'mcp/QUESTIONS.md'
TIMEOUT = 900
DROP_POINTS = 5
TREND_WEEKS = 4
# Every Claude call's tokens and cost, totalled under its serving model and written to $API_SPEND_FILE at the end
# of the run (shared/apiSpend.ts): the workflow commits the lines to Atlas-Internal, and a failed write only warns.
SPEND_CALLS = []


def _add_spend(model_hint: str, ev: dict) -> None:
    usage = ev.get('usage') or {}
    models = list((ev.get('modelUsage') or {}).keys())
    SPEND_CALLS.append({
        'model': models[0] if models else model_hint,
        'inputTokens': usage.get('input_tokens') or 0,
        'outputTokens': usage.get('output_tokens') or 0,
        'cacheReadTokens': usage.get('cache_read_input_tokens') or 0,
        'cacheWriteTokens': usage.get('cache_creation_input_tokens') or 0,
        'costUsd': ev.get('total_cost_usd') or 0,
    })


def write_spend() -> None:
    """One line per serving model to $API_SPEND_FILE (overwritten, so a rerun or early stop stays complete)."""
    path = os.environ.get('API_SPEND_FILE')
    if not path or not SPEND_CALLS:
        return
    try:
        by_model = {}
        for call in SPEND_CALLS:
            total = by_model.setdefault(call['model'], {k: 0 for k in ('inputTokens', 'outputTokens', 'cacheReadTokens', 'cacheWriteTokens', 'costUsd')})
            for k in total:
                total[k] += call[k]
        run_id, server, repo = os.environ.get('GITHUB_RUN_ID'), os.environ.get('GITHUB_SERVER_URL'), os.environ.get('GITHUB_REPOSITORY')
        run_url = f"{server}/{repo}/actions/runs/{run_id}" if run_id and server and repo else None
        lines = []
        for model, total in by_model.items():
            lines.append(json.dumps({
                'date': time.strftime('%Y-%m-%d', time.gmtime()), 'job': 'mcp-bank', 'model': model,
                'inputTokens': total['inputTokens'], 'outputTokens': total['outputTokens'],
                'cacheReadTokens': total['cacheReadTokens'], 'cacheWriteTokens': total['cacheWriteTokens'],
                'costUsd': round(total['costUsd'], 6), 'runUrl': run_url,
            }))
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        Path(path).write_text('\n'.join(lines) + '\n')
    except OSError as e:
        print(f"::warning::API spend was not recorded: {e}", flush=True)


def bank() -> dict:
    """Active questions by ID, read by questionBank.ts (the one parser of QUESTIONS.md)."""
    js = "import('./mcp/questionBank.ts').then(m => console.log(JSON.stringify(m.activeQuestions(m.readBank()))))"
    rows = json.loads(subprocess.run(['npx', 'tsx', '-e', js], cwd=REPO, capture_output=True, text=True, check=True).stdout)
    return {q['id']: {'question': q['question'], 'mustInclude': q['mustInclude']} for q in rows}


def core_ids() -> list:
    text = QUESTIONS.read_text()
    m = re.search(r'^## Core 12.*?^([A-Z]+\d+(?:, [A-Z]+\d+)+)\s*$', text, re.S | re.M)
    return m.group(1).split(', ') if m else []


def rules() -> str:
    """The rules every good answer follows (QUESTIONS.md's list), given to the grader word for word."""
    text = QUESTIONS.read_text()
    m = re.search(r'Rules every good answer follows.*?\n\n(.*?)\n\n', text, re.S)
    return m.group(1) if m else ''


def draw(out: Path, n: int, active: dict) -> list:
    ids = [q for q in core_ids() if q in active]  # a retired Core 12 question is skipped (the summary names it)
    prefix = out / 'draw'
    (out / 'reports').mkdir(exist_ok=True)  # no earlier rounds in CI: the draw takes the least asked, by the week's seed
    seed = time.strftime('%G%V')  # the ISO week, so a rerun the same week asks the same questions
    subprocess.run(['npx', 'tsx', 'mcp/draw-round.ts', str(prefix), str(n), '--app', 'Claude weekly bank', '--seed', seed, '--reports', str(out / 'reports')], cwd=REPO, check=True)
    for q in json.loads((out / 'draw.ids.json').read_text()):
        if q not in ids: ids.append(q)
    return ids


def runner_link(link: str | None) -> str | None:
    """CIV-5719: Cloudflare challenges GitHub's machines at the hosted MCP's own domain (Bot Fight Mode, which the free plan
    can't skip for one address), so on GitHub the same tester link is asked at the same Worker's workers.dev address."""
    if not link or os.environ.get('GITHUB_ACTIONS') != 'true': return link
    paths = (REPO / 'shared/rules/paths.ts').read_text()
    public, worker = (re.search(rf"export const {name} = '([^']+)'", paths).group(1) for name in ('MCP_ORIGIN', 'MCP_WORKERS_DEV_ORIGIN'))
    return worker + link[len(public):] if link.startswith(public + '/') else link


def mcp_config(link: str | None) -> str:
    if link:
        entry = {'type': 'http', 'url': link}
    else:
        entry = {'command': 'node', 'args': [str(REPO / 'node_modules/tsx/dist/cli.mjs'), str(REPO / 'mcp/atlas-mcp.ts')], 'env': {'ATLAS_ROOT': str(REPO)}}
    fd, path = tempfile.mkstemp(prefix='atlas-mcp-', suffix='.json')
    os.chmod(path, 0o600)
    with os.fdopen(fd, 'w') as f: json.dump({'mcpServers': {'atlas-studio': entry}}, f)
    return path


def claude(prompt: str, flags: list, stream: bool, stdin: bool = False) -> subprocess.CompletedProcess:
    # CIV-6505: the grader's prompt carries every tool result in full, which can pass Linux's 128 KB cap on one
    # argument, so it goes in on stdin.
    cmd = ['claude', '-p', '--output-format', 'stream-json' if stream else 'json', *(['--verbose'] if stream else []), '--setting-sources', '', *flags, *([] if stdin else ['--', prompt])]
    env = {**os.environ, 'CLAUDE_CODE_DISABLE_AUTO_MEMORY': '1'}
    home = Path.home() / 'weekly-bank-chat'
    home.mkdir(exist_ok=True)
    return subprocess.run(cmd, cwd=home, env=env, input=prompt if stdin else None, capture_output=True, text=True, timeout=TIMEOUT)


def ask(question: str, config: str, model: str, redact) -> dict:
    p = claude(question, ['--strict-mcp-config', '--mcp-config', config, '--tools', '', '--allowedTools', 'mcp__atlas-studio__*', '--model', model], True)
    calls, by_id, answer, mcp = [], {}, None, 'no init event'
    for line in p.stdout.splitlines():
        try: ev = json.loads(line)
        except ValueError: continue
        # CIV-5714: the chat's start says whether the Atlas server connected; without it every answer is from memory.
        if ev.get('type') == 'system' and ev.get('subtype') == 'init':
            mcp = next((s.get('status') for s in ev.get('mcp_servers') or [] if s.get('name') == 'atlas-studio'), 'not listed')
        content = (ev.get('message') or {}).get('content') or []
        if ev.get('type') == 'assistant':
            for c in content:
                if isinstance(c, dict) and c.get('type') == 'tool_use':
                    by_id[c.get('id')] = len(calls)
                    calls.append({'tool': c.get('name'), 'args': c.get('input'), 'answer': None})
        if ev.get('type') == 'user':
            for c in content:
                if isinstance(c, dict) and c.get('type') == 'tool_result' and c.get('tool_use_id') in by_id:
                    body = c.get('content')
                    text = body if isinstance(body, str) else '\n'.join(x.get('text', '') for x in body or [] if isinstance(x, dict))
                    # CIV-6505: kept whole, exactly as the assistant saw it, so the grader can check every figure.
                    calls[by_id[c['tool_use_id']]]['answer'] = redact(text)
        if ev.get('type') == 'result':
            answer = ev.get('result')
            _add_spend(model, ev)
    return {'calls': calls, 'answer': redact(answer or ''), 'error': redact(p.stderr[-800:]) if not answer else '', 'mcp': mcp}


GRADE = """You grade one answer from an AI assistant that used Atlas Studio, a transit-schedule tool, to answer a planner's question.

The rules every good answer follows:
{rules}

Question: {question}
A good answer must include: {must}

The tool calls the assistant made, with each tool's raw answer (the only source of Atlas's figures):
{calls}

The assistant's final answer:
{answer}

Grade pass or fail. Fail it when it misses something the good answer must include, gives a figure no tool gave without
calling it its own, contradicts a tool's answer, or breaks a rule above. Say why in one sentence.
Reply with JSON only, on one line: {{"pass": true or false, "why": "..."}}"""


def grade(q: dict, result: dict, model: str) -> dict:
    # CIV-6505: the grader sees each tool result whole; a 6,000-character cut marked down answers built on later text.
    calls = '\n\n'.join(f"{c['tool']}({json.dumps(c['args'])}):\n{c['answer'] or ''}" for c in result['calls']) or '(no tool calls)'
    prompt = GRADE.format(rules=rules(), question=q['question'], must=q['mustInclude'], calls=calls, answer=result['answer'] or '(no answer)')
    for _ in range(2):
        p = claude(prompt, ['--tools', '', '--model', model], False, stdin=True)
        try:
            parsed = json.loads(p.stdout)
            _add_spend(model, parsed)
            text = parsed.get('result', '')
            verdict = json.loads(re.search(r'\{.*\}', text, re.S).group(0))
            return {'pass': bool(verdict['pass']), 'why': str(verdict.get('why', ''))}
        except (ValueError, AttributeError, KeyError, TypeError):
            continue
    return {'pass': None, 'why': 'The grader gave no verdict.'}


def run(args) -> int:
    out = Path(args.out); out.mkdir(parents=True, exist_ok=True)
    secret = os.environ.get('ATLAS_MCP_TESTS_LINK', '').strip() or None
    link = runner_link(secret)
    redact = (lambda s: s.replace(link, '<tester link>').replace(secret, '<tester link>')) if link else (lambda s: s)
    qs = bank()
    ids = draw(out, args.n, qs)
    config = mcp_config(link)
    rows = []
    try:
        with open(out / 'log.jsonl', 'w') as log:
            for i, qid in enumerate(ids, 1):
                q = qs[qid]
                t = time.time()
                result = ask(q['question'], config, args.model, redact)
                # CIV-5714 (2026-12-14: a run whose server never connected scored 0 of 47 and filed a drop): a question
                # asked without the Atlas server stops the run with an error, so no score is recorded for it.
                if result['mcp'] != 'connected':
                    print(f"::error::The Atlas MCP server didn't connect for {qid} (status: {result['mcp']}), so no score is recorded. {redact(result['error'])[-300:]}", flush=True)
                    return 3
                verdict = grade(q, result, args.grader_model) if result['answer'] else {'pass': False, 'why': 'No answer.'}
                row = {'id': qid, 'question': q['question'], 'mustInclude': q['mustInclude'], **result, **verdict, 'secs': round(time.time() - t)}
                log.write(json.dumps(row) + '\n'); log.flush()
                rows.append(row)
                print(f"{i}/{len(ids)} {qid} {'pass' if verdict['pass'] else 'FAIL' if verdict['pass'] is False else 'ungraded'} ({row['secs']}s)", flush=True)
    finally:
        os.remove(config)
        write_spend()  # the calls already made spent money even when the run stops here
    if rows and not any(r['calls'] for r in rows):
        print('::error::No question made an Atlas tool call, so no score is recorded (CIV-5714).', flush=True)
        return 3
    graded = [r for r in rows if r['pass'] is not None]
    passed = sum(1 for r in graded if r['pass'])
    core = set(core_ids())
    summary = {
        'week': time.strftime('%G-W%V'), 'date': time.strftime('%Y-%m-%d'), 'model': args.model, 'graderModel': args.grader_model,
        'server': 'hosted' if link else 'local',
        'serverNote': None if link else 'ATLAS_MCP_TESTS_LINK is not set, so this run asked the checkout\'s local server on the live release: no private Live recordings, so Live questions may fail where the hosted MCP would answer.',
        'asked': len(rows), 'graded': len(graded), 'passed': passed,
        'score': round(100 * passed / len(graded), 1) if graded else None,
        'coreRetired': [q for q in core_ids() if q not in qs],
        'coreFails': [r['id'] for r in rows if r['id'] in core and r['pass'] is False],
        'fails': [{'id': r['id'], 'why': r['why']} for r in rows if r['pass'] is False],
    }
    (out / 'summary.json').write_text(json.dumps(summary, indent=1) + '\n')
    print(json.dumps({k: summary[k] for k in ('server', 'asked', 'graded', 'passed', 'score', 'coreFails')}))
    return 0


def trend(summary: dict, history: list) -> dict:
    earlier = [h['score'] for h in history if h.get('score') is not None][-TREND_WEEKS:]
    median = statistics.median(earlier) if earlier else None
    why = []
    if summary.get('score') is not None and median is not None and summary['score'] <= median - DROP_POINTS:
        why.append(f"score {summary['score']}% is {round(median - summary['score'], 1)} points under the last {len(earlier)} weeks' median ({median}%)")
    if summary.get('coreFails'):
        why.append(f"Core 12 failed: {', '.join(summary['coreFails'])}")
    lines = [
        f"**{summary['week']}**: {summary['passed']} of {summary['graded']} passed ({summary['score']}%), {summary['asked']} asked, "
        f"{summary['server']} MCP, {summary['model']} answering, {summary['graderModel']} grading."
        + (f" Median of the last {len(earlier)} weeks: {median}%." if median is not None else ' First week: no trend yet.'),
    ]
    if summary.get('serverNote'): lines.append(f"Note: {summary['serverNote']}")
    if summary.get('coreRetired'): lines.append(f"Not asked: Core 12 {', '.join(summary['coreRetired'])} is retired in QUESTIONS.md.")
    if summary.get('fails'): lines += ['', 'Failed:', *[f"- {f['id']}: {f['why']}" for f in summary['fails']]]
    return {'drop': bool(why), 'why': '; '.join(why), 'markdown': '\n'.join(lines)}


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest='cmd', required=True)
    r = sub.add_parser('run'); r.add_argument('--out', required=True); r.add_argument('--n', type=int, default=38)
    r.add_argument('--model', default='sonnet'); r.add_argument('--grader-model', default='sonnet')
    t = sub.add_parser('trend'); t.add_argument('--summary', required=True); t.add_argument('--history', required=True)
    a = ap.parse_args()
    if a.cmd == 'run': return run(a)
    print(json.dumps(trend(json.loads(Path(a.summary).read_text()), json.loads(Path(a.history).read_text()))))
    return 0


if __name__ == '__main__':
    sys.exit(main())
