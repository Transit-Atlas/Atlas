import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MCP_DOCS, MCP_SETUP, mcpSetupApps } from '../../shared/mcpDocsCopy';
import { MCP_APP_LABELS } from '../../shared/mcpAppLabels';
import { AI_ASSISTANT_COPY } from '../../shared/noticeCopy/marketingCards';
import { AI_APPS, appsForStudioPage, MCP_TEST_TALLY, namedAiText, supportedAiApps, YOUR_AI_APP, type McpTestTally } from '../../shared/mcpTestTally';

// CIV-4287 (Ryan, 2026-12-06: "should we not have a list that these cards can pull from of which ones we support
// instead"): one list of supported AI apps (AI_APPS, named only once one qualifies: 300 graded, 9 in 10 right); the setup page, the MCP page
// and the AI page's cards read their app names from it.
describe('the supported AI apps list (CIV-4287)', () => {
  const row = (app: 'Claude Code' | 'Gemini' | 'Codex', scored: number, passed: number) => ({ app, rounds: 1, questions: scored, scored, passed, failed: scored - passed, lastRound: '', bankGraded: scored, bankRight: passed, meetsBar: false });
  const withApps = (...apps: ReturnType<typeof row>[]): McpTestTally => ({ ...MCP_TEST_TALLY, apps });

  it('holds the apps that qualify to be named', () => {
    const listed = appsForStudioPage().map(r => r.app);
    expect(supportedAiApps().map(a => a.tally)).toEqual(AI_APPS.map(a => a.tally).filter(app => listed.includes(app)));
  });

  // Ryan, 2026-12-06: "300 with 9 in 10 right", each question once per MCP version: the tally (CIV-3199) decides, not the app.
  it('names only the apps the tally reports as qualifying, whatever their raw counts', () => {
    const t = withApps(row('Claude Code', 900, 900), row('Codex', 12, 5));
    expect(appsForStudioPage(t)).toEqual([]);
    // CIV-4220: the tally's own meetsBar decides, never a hand-kept list.
    expect(appsForStudioPage(withApps(row('Claude Code', 900, 900), { ...row('Codex', 12, 5), meetsBar: true })).map(r => r.app)).toEqual(['Codex']);
  });

  it('names no app today, so cards and help say "your AI app"', () => {
    expect(supportedAiApps()).toEqual([]);
    expect(namedAiText()).toBe(YOUR_AI_APP);
    // CIV-4287: the hosted card is Ryan's own text (2026-12-07, word for word, "existing" in italics) and names no app.
    expect(AI_ASSISTANT_COPY.cards.hosted).toMatchObject({ text: 'Add Atlas to your existing workplace AI solutions and better understand your data in minutes.', emphasis: 'existing' });
    expect(MCP_DOCS.intro).toContain(YOUR_AI_APP);
  });

  // CIV-4494 (Ryan: "this page is not complete"): the setup page gives full steps for every app the test tally lists.
  // CIV-4922 (Ryan: "could be better and more consistently worded"): every app's steps have one shape: add the
  // connection (with its link or command), let its tools run without asking, check it's on, ask a question.
  it('gives every tested app its steps, all in the same four-step shape', () => {
    // Ryan, 2026-12-10 ("they shouldnt be here unless i have tested them"): only apps marked tested show; every app,
    // shown or hidden, keeps the same shape.
    const tested = mcpSetupApps();
    expect(tested.map(app => app.id)).toEqual(MCP_SETUP.apps.filter(a => 'tested' in a && a.tested).map(a => a.id));
    // CIV-5519 / CIV-5524: ChatGPT and Gemini on the web, added on Ryan's own accounts (2026-12-13).
    expect(tested.map(app => app.id)).toEqual(['claude', 'chatgpt-web', 'gemini-web']);
    for (const app of MCP_SETUP.apps) {
      expect([app.id, app.steps.map(step => step.text.split(':')[0])]).toEqual([app.id, ['Add the connection', 'Let its tools run without asking each time', 'Check it’s on', 'Ask it about a route, such as how often it runs at midday.']]);
      expect([app.id, 'code' in app.steps[0]]).toEqual([app.id, true]);
    }
  });

  // CIV-5527: every heading is its "App · Platform" label from the one map; Claude Code stays hidden until CIV-5002.
  it('heads each shown app with its App · Platform label, and keeps untested apps hidden', () => {
    expect(mcpSetupApps().map(app => app.name)).toEqual([MCP_APP_LABELS.claudeWeb, MCP_APP_LABELS.chatgptWeb, MCP_APP_LABELS.geminiWeb]);
    expect(mcpSetupApps().map(app => app.id)).not.toContain('claude-code');
    expect(MCP_SETUP.apps.find(a => a.id === 'claude-code')!.steps[0].code).toMatch(/^claude mcp add --transport http atlas-studio /);
  });

  it('the AI page card and the MCP page name every supported AI and no other', () => {
    for (const text of [AI_ASSISTANT_COPY.cards.hosted.text, MCP_DOCS.intro]) {
      for (const a of AI_APPS) expect([a.ai, text.includes(a.ai)]).toEqual([a.ai, supportedAiApps().includes(a)]);
    }
  });
});

// Guard: no AI app's name is typed anywhere under src/ outside tests; pages read it from AI_APPS.
describe('guard: no AI app name is hand-typed in src/ (CIV-4287)', () => {
  const SRC = join(__dirname, '..');
  const files = (dir: string): string[] => readdirSync(dir).flatMap(name => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__tests__' || name === 'data' ? [] : files(path);
    return /\.(ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : [];
  });
  const names = [...new Set(AI_APPS.flatMap(a => [a.ai, a.app]))];

  it('finds none', () => {
    const hits = files(SRC).flatMap(path => {
      const code = readFileSync(path, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      return names.filter(n => new RegExp(`['"\`][^'"\`\\n]*\\b${n}\\b`).test(code)).map(n => `${relative(SRC, path)}: ${n}`);
    });
    expect(hits).toEqual([]);
  });
});
