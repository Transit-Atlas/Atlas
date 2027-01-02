#!/usr/bin/env python3
"""CIV-4522: one MCP test-round runner for every app (replaces _reports/mcp-tests run-round.py, run-agy*.py, run-codex*.py).

Each question is asked in a fresh chat (no resume between questions, per the MCP testing rule), the tool calls of every
app are logged, and a round stopped by an app's quota picks up where it left off with --resume (#2311).

  python3 mcp/run-round.py --app claude|codex|agy --server hosted|local|<mcp-config.json> \\
      --questions <round>-questions.txt --out <reports dir>/<round> [--model M] [--locked] [--resume] [--dry-run]

--server hosted   the hosted tester link, read from ~/.config/atlas-studio/mcp-chat.json (never typed, logged or passed
                  on a command line; only its host is kept in the meta file)
--server local    this checkout's mcp/atlas-mcp.ts over stdio
--server <file>   a Claude-style MCP config file whose "atlas-studio" entry is used (Claude only: a branch server)
--locked          Claude only: no built-in tools, only atlas-studio (without it, the web tools too)
                  Neither mode loads settings, CLAUDE.md or memory, and each question starts in an empty folder
--resume          keep <out>.jsonl and ask only the questions it doesn't answer yet (after a quota stop)
--dry-run         print what would run, one line per question; runs nothing and writes nothing
--no-tally        skip rebuilding the test tally at the end

Writes <out>.jsonl (one line per answered question: q, question, app, tools, answer, secs, stderr), <out>.meta.json (what
was tested) and <out>.scores.json (every question unscored, for score-round.ts) and <out>.tools.json (a mark for each tool result, for mark-tools.ts), then rebuilds the test tally. A question
an app refuses for quota isn't written, so --resume asks it again; the run stops there with exit code 3.
A blank answer with no quota message is asked up to 3 times; if it stays blank it isn't written either, the run
goes on, prints BLANK ANSWER for it and ends with exit code 4, and --resume asks just those (CIV-4506, #2311).

`run-round.py proxy --log <file> (--hosted | -- <server command>)` is the stdio bridge agy launches: it forwards to the
hosted link or a local server and appends each tools/call to <file>, since agy's own output lists no tool calls.
"""
import argparse, datetime, json, os, re, shlex, shutil, subprocess, sys, tempfile, time
from pathlib import Path

REPO = Path(__file__).resolve().parents[1]
LINK_FILE = Path.home() / '.config/atlas-studio/mcp-chat.json'
QUOTA = re.compile(r'usage limit|quota|rate.?limit|resource.?exhausted|limit reached|\b429\b', re.I)
TIMEOUT = 900


def reports_dir() -> Path:
    """The main checkout's _reports/mcp-tests (as build-test-tally.ts finds it), shared by every worktree."""
    common = subprocess.run(['git', 'rev-parse', '--path-format=absolute', '--git-common-dir'], cwd=REPO, capture_output=True, text=True).stdout.strip()
    return Path(common).parent / '_reports/mcp-tests'


def hosted_link() -> str:
    return json.load(open(LINK_FILE))['mcpServers']['atlas-studio']['url']


def node() -> str:
    return shutil.which('node') or '/opt/homebrew/bin/node'


def local_server() -> list[str]:
    return [node(), str(REPO / 'node_modules/tsx/dist/cli.mjs'), str(REPO / 'mcp/atlas-mcp.ts')]


def redact(text: str, secrets: list[str]) -> str:
    for s in secrets:
        if s: text = text.replace(s, '<tester link>')
    return text


# ---- what was tested (was runmeta.py) ----

def _initialize() -> str:
    return json.dumps({'jsonrpc': '2.0', 'id': 0, 'method': 'initialize', 'params': {'protocolVersion': '2025-06-18'}})


def meta_hosted(url: str, client: str) -> dict:
    """A hosted server: its version from initialize; only the host is kept (the link holds the tester's token)."""
    import urllib.request
    req = urllib.request.Request(url, data=_initialize().encode(), headers={'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'User-Agent': 'atlas-mcp-test'})
    try:
        body = urllib.request.urlopen(req, timeout=60).read().decode()
        line = body if body.lstrip().startswith('{') else next(l[5:] for l in body.splitlines() if l.startswith('data:'))
        version = json.loads(line)['result']['serverInfo']['version']
    except Exception:
        version = None
    return {'date': datetime.datetime.now().isoformat(timespec='minutes'), 'client': client, 'serverVersion': version, 'hosted': url.split('/')[2]}


def meta_local(cmd: list[str], client: str) -> dict:
    p = subprocess.run(cmd, input=_initialize() + '\n', capture_output=True, text=True, timeout=120, env={**os.environ, 'ATLAS_ROOT': str(REPO)})
    try: version = json.loads(p.stdout.splitlines()[0])['result']['serverInfo']['version']
    except Exception: version = None
    git = lambda *a: subprocess.run(['git', '-C', str(REPO), *a], capture_output=True, text=True).stdout.strip()
    caches = REPO / 'tmp/agency-pages-cache'
    releases = sorted(os.listdir(caches)) if caches.is_dir() else []
    return {'date': datetime.datetime.now().isoformat(timespec='minutes'), 'client': client, 'serverVersion': version, 'script': cmd[-1],
            'commit': git('rev-parse', '--short', 'HEAD'), 'branch': git('rev-parse', '--abbrev-ref', 'HEAD'),
            'uncommittedChanges': bool(git('status', '--porcelain', '--', 'mcp', 'shared')), 'dataRelease': releases[-1] if releases else None}


def start_scores(out: str, n: int) -> None:
    """CIV-4221: one pass/fail per question, unscored (null) until score-round.ts fills it in."""
    path = out + '.scores.json'
    if not os.path.exists(path):
        json.dump({str(i): None for i in range(1, n + 1)}, open(path, 'w'), indent=1)


def fresh_dir():
    """CIV-6853: each question starts in its own empty folder, so no checkout or notes sit where the app looks."""
    return tempfile.TemporaryDirectory(prefix='atlas-round-')


# CIV-6853: an outside user has no Atlas code, and a fresh folder alone doesn't stop a shell from finding it elsewhere on
# this Mac. So a "normal" Claude round gets the web tools only: no shell, file, search or agent tools.
NORMAL_TOOLS = 'WebSearch,WebFetch,ToolSearch'


# ---- one question per app; each returns (tools, answer, raw text, stderr) ----

def returned_text(content) -> str:
    """A tool result's text: a string, or the text blocks of a list."""
    if isinstance(content, list):
        return '\n'.join(b.get('text', '') for b in content if isinstance(b, dict))
    return content if isinstance(content, str) else json.dumps(content)


def ask_claude(q: str, ctx: dict):
    cmd = ['claude', '-p', '--output-format', 'stream-json', '--verbose', *ctx['claude_flags'], '--', q]
    with fresh_dir() as cwd:
        p = subprocess.run(cmd, cwd=cwd, env=ctx['env'], capture_output=True, text=True, timeout=TIMEOUT)
    tools, results, calls = [], [], {}
    for line in p.stdout.splitlines():
        try: ev = json.loads(line)
        except Exception: continue
        if ev.get('type') == 'assistant':
            for c in ev['message'].get('content', []):
                if c.get('type') != 'tool_use': continue
                calls[c.get('id')] = {'name': c['name'], 'input': c.get('input')}
                tools.append(calls[c.get('id')])
        if ev.get('type') == 'user' and isinstance((ev.get('message') or {}).get('content'), list):
            # CIV-7315: what each call returned, saved beside it, so grading reads what the app saw.
            for c in ev['message']['content']:
                if c.get('type') == 'tool_result' and c.get('tool_use_id') in calls:
                    calls[c['tool_use_id']]['return'] = returned_text(c.get('content'))
        if ev.get('type') == 'result':
            results.append(None if ev.get('is_error') else ev.get('result'))
    # CIV-6853: a second result is a follow-up to a background notice, not the answer. Nothing is saved then, so the
    # round asks again and fails loudly rather than grading the follow-up line.
    answer = results[0] if len(results) == 1 else None
    return tools, answer, p.stdout, p.stderr


def ask_codex(q: str, ctx: dict):
    cmd = ['codex', 'exec', *ctx['codex_flags'], '--', q]
    with fresh_dir() as cwd:
        p = subprocess.run(cmd, cwd=cwd, env=ctx['env'], stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=TIMEOUT)
    events = []
    for line in p.stdout.splitlines():
        try: events.append(json.loads(line))
        except Exception: pass
    done = [e['item'] for e in events if e.get('type') == 'item.completed' and isinstance(e.get('item'), dict)]
    tools = [{'name': i.get('tool') or i.get('type'), 'input': i.get('arguments'), **({'return': returned_text((i.get('result') or {}).get('content'))} if isinstance(i.get('result'), dict) else {})}
             for i in done if i.get('type') not in ('agent_message', 'reasoning')]
    answer = next((i.get('text') for i in reversed(done) if i.get('type') == 'agent_message'), None)
    return tools, answer, p.stdout, p.stderr


def ask_agy(q: str, ctx: dict):
    log = Path(ctx['tool_log']); start = log.stat().st_size if log.exists() else 0
    cmd = ['agy', f'--print={q}', '--settings', str(ctx['agy_settings']), '--output-format', 'json', *(['--model', ctx['model']] if ctx['model'] else []), *(['--effort', ctx['effort']] if ctx.get('effort') else [])]
    p = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=TIMEOUT, cwd=ctx['agy_settings'].parent)
    try: o = json.loads(p.stdout)
    except Exception: o = {}
    tools = []
    if log.exists():
        with open(log) as f:
            f.seek(start)
            tools = [json.loads(l) for l in f if l.strip()]
    return tools, o.get('response'), p.stdout, p.stderr


# CIV-6653 (Ryan, via the manager, 2026-12-21): agy may test the MCP, "but never on a top-tier model". An agy round names
# its model and effort (the CLI's defaults are not taken), and never a High or XHigh model or a high, xhigh or max effort.
AGY_EFFORTS = ('none', 'low', 'medium')
AGY_TOP_TIER = re.compile(r'-(x?high|max)$', re.I)


def agy_model_refusal(a) -> str | None:
    if a.app != 'agy':
        return '--effort is for --app agy' if a.effort else None
    if not a.model: return 'agy needs --model (a Low or Medium model; the default is not taken)'
    if AGY_TOP_TIER.search(a.model): return f'agy never runs a top-tier model: {a.model}'
    if not a.effort: return 'agy needs --effort (none, low or medium; the default is not taken)'
    if a.effort not in AGY_EFFORTS: return f'agy never runs at effort {a.effort}: use none, low or medium'
    return None


ASK = {'claude': ask_claude, 'codex': ask_codex, 'agy': ask_agy}
BLANK_TRIES = 3  # CIV-4506 (#2311): a blank answer with no error is asked again, then fails loudly


def ask_until_answered(app: str, q: str, ctx: dict, secrets: list[str], pause: float = 5):
    """Asks up to BLANK_TRIES times while the answer comes back blank. Returns (tools, answer, raw, err, tries);
    answer stays blank only when every try was blank (or the app is out of quota, which is never retried)."""
    for tries in range(1, BLANK_TRIES + 1):
        tools, answer, raw, err = ASK[app](q, ctx)
        raw, err = redact(raw or '', secrets), redact(err or '', secrets)
        answer = redact(answer, secrets) if isinstance(answer, str) else None
        for t in tools:
            if isinstance(t.get('return'), str): t['return'] = redact(t['return'], secrets)
        if (answer and answer.strip()) or QUOTA.search(raw + err): break
        if tries < BLANK_TRIES: time.sleep(pause)
    return tools, answer, raw, err, tries


def setup(args, out: str, dry: bool):
    """Each app's flags for --server; returns (ctx, meta-thunk, cleanup). Nothing secret goes on a command line."""
    ctx = {'env': dict(os.environ), 'model': args.model, 'effort': getattr(args, 'effort', None), 'claude_flags': [], 'codex_flags': []}
    secrets, cleanups = [], []
    hosted = args.server == 'hosted'
    if hosted and not dry: secrets.append(hosted_link())
    if args.app == 'claude':
        if args.server == 'local':
            cfg = {'mcpServers': {'atlas-studio': {'command': local_server()[0], 'args': local_server()[1:], 'env': {'ATLAS_ROOT': str(REPO)}}}}
        elif hosted:
            cfg = {'mcpServers': {'atlas-studio': {'type': 'http', 'url': secrets[0] if secrets else '<tester link>'}}}
        else:
            cfg = json.load(open(args.server))
            # A link from a config file is as private as the hosted one: never saved (CIV-7315).
            url = cfg['mcpServers']['atlas-studio'].get('url')
            if url: secrets.append(url)
        fd, path = tempfile.mkstemp(prefix='atlas-mcp-', suffix='.json'); os.chmod(path, 0o600)
        with os.fdopen(fd, 'w') as f: json.dump({'mcpServers': {'atlas-studio': cfg['mcpServers']['atlas-studio']}}, f)
        cleanups.append(lambda: os.remove(path))
        # Only this server, under the usual name, so another atlas-studio entry can't answer instead.
        ctx['claude_flags'] = ['--strict-mcp-config', '--mcp-config', path]
        if args.model: ctx['claude_flags'] += ['--model', args.model]
        # Neither mode reads this Mac's settings, CLAUDE.md, memory or extra folders; no background task can add a turn.
        ctx['claude_flags'] += ['--setting-sources', '', '--tools', '' if args.locked else NORMAL_TOOLS]
        ctx['claude_flags'] += ['--allowedTools', 'mcp__atlas-studio__*'] if args.locked else ['--permission-mode', 'auto']
        ctx['env']['CLAUDE_CODE_DISABLE_AUTO_MEMORY'] = '1'
        ctx['env']['CLAUDE_CODE_DISABLE_BACKGROUND_TASKS'] = '1'
        srv = cfg['mcpServers']['atlas-studio']
        client = f"claude-code {'locked' if args.locked else 'normal'}"
        meta = (lambda: meta_hosted(srv['url'], client)) if srv.get('type') == 'http' else (lambda: meta_local([srv['command'], *srv['args']], client))
    elif args.app == 'codex':
        # A private CODEX_HOME (mode 700, removed at the end) holds the server entry; ~/.codex is never edited.
        home = tempfile.mkdtemp(prefix='codexhome-'); os.chmod(home, 0o700)
        cleanups.append(lambda: shutil.rmtree(home, ignore_errors=True))
        auth = Path.home() / '.codex/auth.json'
        if auth.exists(): os.symlink(auth, os.path.join(home, 'auth.json'))
        if hosted:
            entry = f'url = {json.dumps(secrets[0] if secrets else "<tester link>")}\n'
        elif args.server == 'local':
            s = local_server()
            entry = f'command = {json.dumps(s[0])}\nargs = {json.dumps(s[1:])}\nenv = {{ ATLAS_ROOT = {json.dumps(str(REPO))} }}\n'
        else:
            sys.exit('codex takes --server hosted or local')
        fd = os.open(os.path.join(home, 'config.toml'), os.O_WRONLY | os.O_CREAT, 0o600)
        with os.fdopen(fd, 'w') as f: f.write(f'[mcp_servers.atlas-studio]\n{entry}default_tools_approval_mode = "approve"\n')
        ctx['env']['CODEX_HOME'] = home
        ctx['codex_flags'] = ['-c', 'web_search="disabled"', '--disable', 'shell_tool', '--disable', 'apps', '--disable', 'plugins', '--disable', 'memories',
                              '-c', 'sandbox_mode="read-only"', '--skip-git-repo-check', '--json', *(['-m', args.model] if args.model else [])]
        meta = (lambda: meta_hosted(secrets[0], 'codex')) if hosted else (lambda: meta_local(local_server(), 'codex'))
    else:
        if args.server not in ('hosted', 'local'): sys.exit('agy takes --server hosted or local')
        ctx['agy_settings'] = Path(args.agy_settings or reports_dir() / 'agy/agy-settings.json')
        # The proxy's tool log sits outside the reports folder (the tally reads every file there); each question's calls
        # are copied into <out>.jsonl.
        fd, ctx['tool_log'] = tempfile.mkstemp(prefix='atlas-agy-tools-', suffix='.jsonl'); os.close(fd)
        cleanups.append(lambda: os.remove(ctx['tool_log']))
        proxy = [sys.executable, str(Path(__file__).resolve()), 'proxy', '--log', ctx['tool_log'], *(['--hosted'] if hosted else ['--', *local_server()])]
        add = ['agy', 'mcp', 'add', *([] if hosted else ['-e', f'ATLAS_ROOT={REPO}']), 'atlas-studio-test', *proxy]
        if dry:
            print('would run:', shlex.join(add))
        else:
            subprocess.run(add, check=True, capture_output=True)
            cleanups.append(lambda: subprocess.run(['agy', 'mcp', 'remove', 'atlas-studio-test'], capture_output=True))
        client = f"agy {args.model} effort {args.effort}"
        meta = (lambda: meta_hosted(secrets[0], client)) if hosted else (lambda: meta_local(local_server(), client))
    return ctx, meta, secrets, cleanups


def answered(path: str) -> set[int]:
    if not os.path.exists(path): return set()
    done = set()
    for line in open(path):
        try: done.add(int(json.loads(line)['q']))
        except Exception: pass
    return done


def run(args) -> int:
    out = args.out.removesuffix('.jsonl')
    qs = [l.strip() for l in open(args.questions) if l.strip()]
    log_path = out + '.jsonl'
    if os.path.exists(log_path) and not args.resume and not args.dry_run:
        sys.exit(f'{log_path} exists: pass --resume to finish it, or pick another --out')
    done = answered(log_path) if args.resume else set()
    ctx, meta, secrets, cleanups = setup(args, out, args.dry_run)
    try:
        if args.dry_run:
            for i, q in enumerate(qs, 1):
                print(f'{i}/{len(qs)} {"done, skipped" if i in done else "would ask"} ({args.app}, fresh chat): {q[:80]}')
            return 0
        if not os.path.exists(out + '.meta.json'):
            # CIV-5230: the model asked (--model) goes in the meta too, so the tally can show results by AI model.
            json.dump({**meta(), **({'model': args.model} if getattr(args, 'model', None) else {})}, open(out + '.meta.json', 'w'), indent=1)
        start_scores(out, len(qs))
        blanks = []
        with open(log_path, 'a') as log:
            for i, q in enumerate(qs, 1):
                if i in done: continue
                t = time.time()
                tools, answer, raw, err, tries = ask_until_answered(args.app, q, ctx, secrets)
                if not (answer and answer.strip()) and QUOTA.search(raw + err):
                    print(f'{i}/{len(qs)} stopped: the app is out of quota. Rerun with --resume when it resets.', flush=True)
                    return 3
                if not (answer and answer.strip()):
                    # Not logged, so --resume asks it again; the run ends with exit 4 and the list.
                    blanks.append(i)
                    tail = (err.strip() or raw.strip())[-300:] or 'no output at all'
                    print(f'{i}/{len(qs)} BLANK ANSWER: {args.app} gave no answer in {tries} tries, nothing logged. Last output: {tail}', file=sys.stderr, flush=True)
                    continue
                log.write(json.dumps({'q': i, 'question': q, 'app': args.app, 'tools': tools, 'answer': answer, 'secs': round(time.time() - t), 'stderr': err[-800:]}) + '\n'); log.flush()
                print(f'{i}/{len(qs)} {round(time.time() - t)}s tools={[x.get("name") for x in tools]}', flush=True)
    finally:
        for c in cleanups: c()
    # CIV-8183: a mark for each tool result, in <out>.tools.json, for whoever grades the answers.
    if os.path.exists(log_path): subprocess.run(['npx', 'tsx', 'mcp/mark-tools.ts', os.path.abspath(out)], cwd=REPO)
    if not args.no_tally: subprocess.run(['npx', 'tsx', 'mcp/build-test-tally.ts'], cwd=REPO)
    if blanks:
        print(f'FAILED: {len(blanks)} blank answer(s), questions {blanks}. Rerun with --resume to ask only those.', file=sys.stderr, flush=True)
        return 4
    return 0


# ---- the stdio bridge agy launches ----

def proxy(args) -> int:
    log = open(args.log, 'a')
    def note(line: str):
        try: msg = json.loads(line)
        except Exception: return
        if msg.get('method') == 'tools/call':
            p = msg.get('params') or {}
            log.write(json.dumps({'name': p.get('name'), 'input': p.get('arguments')}) + '\n'); log.flush()
    if not args.hosted:
        child = subprocess.Popen(args.cmd, stdin=subprocess.PIPE, stdout=sys.stdout, text=True, env={**os.environ, 'ATLAS_ROOT': str(REPO)})
        for line in sys.stdin:
            note(line); child.stdin.write(line); child.stdin.flush()
        child.stdin.close()
        return child.wait()
    import urllib.request
    url, sid = hosted_link(), None
    for line in sys.stdin:
        line = line.strip()
        if not line: continue
        try: msg = json.loads(line)
        except Exception: continue
        note(line)
        h = {'Content-Type': 'application/json', 'Accept': 'application/json, text/event-stream', 'User-Agent': 'atlas-mcp-test'}
        if sid: h['Mcp-Session-Id'] = sid
        try:
            r = urllib.request.urlopen(urllib.request.Request(url, data=line.encode(), headers=h), timeout=120)
            sid = r.headers.get('Mcp-Session-Id') or sid
            body = r.read().decode()
        except Exception:
            if 'id' in msg:
                sys.stdout.write(json.dumps({'jsonrpc': '2.0', 'id': msg['id'], 'error': {'code': -32000, 'message': "Atlas couldn't be reached"}}) + '\n'); sys.stdout.flush()
            continue
        if 'id' not in msg or not body.strip(): continue
        outs = [body.strip()] if body.lstrip()[:1] in ('{', '[') else [l[5:].strip() for l in body.splitlines() if l.startswith('data:')]
        for o in outs:
            sys.stdout.write(o.replace('\n', ' ') + '\n'); sys.stdout.flush()
    return 0


def main() -> int:
    if len(sys.argv) > 1 and sys.argv[1] == 'proxy':
        ap = argparse.ArgumentParser(prog='run-round.py proxy')
        ap.add_argument('--log', required=True); ap.add_argument('--hosted', action='store_true'); ap.add_argument('cmd', nargs='*')
        a = ap.parse_args(sys.argv[2:])
        if not a.hosted and not a.cmd: ap.error('give --hosted or -- <server command>')
        return proxy(a)
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--app', required=True, choices=sorted(ASK))
    ap.add_argument('--server', required=True, help='hosted, local, or a Claude MCP config file')
    ap.add_argument('--questions', required=True); ap.add_argument('--out', required=True)
    ap.add_argument('--model'); ap.add_argument('--locked', action='store_true'); ap.add_argument('--agy-settings')
    ap.add_argument('--effort', help='agy only: none, low or medium (required for agy)')
    ap.add_argument('--resume', action='store_true'); ap.add_argument('--dry-run', action='store_true')
    ap.add_argument('--no-tally', action='store_true', help="don't rebuild shared/data/mcp-test-tally.json afterwards")
    a = ap.parse_args()
    if a.locked and a.app != 'claude': ap.error('--locked is for --app claude')
    agy_refusal = agy_model_refusal(a)
    if agy_refusal: ap.error(agy_refusal)
    return run(a)


if __name__ == '__main__':
    sys.exit(main())
