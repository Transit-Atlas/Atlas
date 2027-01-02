#!/usr/bin/env python3
"""CIV-5679 (from CIV-5562's /tmp runner): an MCP test round in Cursor's CLI (cursor-agent). Each question is asked in a
fresh Cursor agent chat against the hosted atlas-studio link, through run-round.py's stdio proxy: the proxy reads the link
from ~/.config/atlas-studio/mcp-chat.json, so it is never written here, logged or passed on a command line. Writes
<out>.jsonl / .meta.json / .scores.json in run-round.py's format, which the test tally counts as Cursor. One Cursor
process at a time.

  python3 -B mcp/run-cursor-round.py <questions.txt> <out prefix> <model> [--resume]

The Cursor workspace is made fresh in a temporary folder: it allows only atlas-studio's tools and denies the shell and
file writes. Turn Cursor's GitHub plugin off in Cursor's own settings before a round (it isn't a workspace setting).
"""
import sys
sys.dont_write_bytecode = True  # no __pycache__ beside the runners
import importlib.util, json, os, subprocess, tempfile, time
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('run_round', HERE / 'run-round.py')
rr = importlib.util.module_from_spec(spec); spec.loader.exec_module(rr)

WORKSPACE_PERMISSIONS = {'permissions': {'allow': ['Mcp(atlas-studio:*)'], 'deny': ['Shell(*)', 'Write(**)']}}


def workspace() -> tuple[Path, str]:
    ws = Path(tempfile.mkdtemp(prefix='cursor-round-ws-'))
    (ws / '.cursor').mkdir()
    # The proxy's call log sits outside the reports folder, which the test tally reads as chats.
    toollog = str(ws / 'tools.jsonl'); open(toollog, 'a').close()
    proxy = {'command': sys.executable, 'args': ['-B', str(HERE / 'run-round.py'), 'proxy', '--log', toollog, '--hosted']}
    (ws / '.cursor/mcp.json').write_text(json.dumps({'mcpServers': {'atlas-studio': proxy}}, indent=1))
    (ws / '.cursor/cli.json').write_text(json.dumps(WORKSPACE_PERMISSIONS, indent=1))
    return ws, toollog


def main() -> None:
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    if len(args) != 3: sys.exit(__doc__)
    qfile, out, model = args
    resume = '--resume' in sys.argv
    log_path = out + '.jsonl'
    if os.path.exists(log_path) and not resume: sys.exit(f'{log_path} exists; pass --resume')
    done = rr.answered(log_path) if resume else set()
    ws, toollog = workspace()
    secrets = [rr.hosted_link()]
    qs = [l.strip() for l in open(qfile) if l.strip()]
    if not os.path.exists(out + '.meta.json'):
        json.dump({**rr.meta_hosted(secrets[0], f'cursor-agent {model}'), 'model': model}, open(out + '.meta.json', 'w'), indent=1)
    rr.start_scores(out, len(qs))

    def ask(q: str):
        start = os.path.getsize(toollog)
        cmd = ['cursor-agent', '-p', '--output-format', 'json', '--model', model, '--approve-mcps', '--trust', '--workspace', str(ws), q]
        p = subprocess.run(cmd, cwd=ws, stdin=subprocess.DEVNULL, capture_output=True, text=True, timeout=900)
        try: o = json.loads(p.stdout)
        except ValueError: o = {}
        with open(toollog) as f:
            f.seek(start); tools = [json.loads(l) for l in f if l.strip()]
        return tools, o.get('result'), p.stdout, p.stderr

    with open(log_path, 'a') as log:
        for i, q in enumerate(qs, 1):
            if i in done: continue
            t = time.time()
            tools, answer, raw, err = ask(q)
            raw, err = rr.redact(raw or '', secrets), rr.redact(err or '', secrets)
            answer = rr.redact(answer, secrets) if isinstance(answer, str) else None
            if not (answer and answer.strip()):
                tail = (err.strip() or raw.strip())[-300:]
                if rr.QUOTA.search(raw + err) or 'out of usage' in (raw + err): print(f'{i} stopped: quota. {tail}', flush=True); sys.exit(3)
                print(f'{i} BLANK: {tail}', flush=True); continue
            log.write(json.dumps({'q': i, 'question': q, 'app': 'cursor', 'tools': tools, 'answer': answer, 'secs': round(time.time() - t), 'stderr': err[-800:]}) + '\n'); log.flush()
            print(f'{i}/{len(qs)} {round(time.time() - t)}s tools={[x.get("name") for x in tools]}', flush=True)
    subprocess.run(['npx', 'tsx', 'mcp/mark-tools.ts', os.path.abspath(out)], cwd=rr.REPO)  # CIV-8183: a mark for each tool result
    print('DONE', flush=True)


if __name__ == '__main__':
    main()
