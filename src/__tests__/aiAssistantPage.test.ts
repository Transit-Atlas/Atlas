import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

// CIV-3254 (Ryan, 2026-11-28, picked 1: "keep the card the same visibility as the feature"): the AI assistant page and
// its About card share ONE switch, FEATURES.aiAssistant, and their words come only from AI_ASSISTANT_COPY.
const src = (f: string) => readFileSync(join(import.meta.dirname, '..', f), 'utf8');

describe('the AI assistant page and its About card (CIV-3254)', () => {
  it('the route and the About card read the same one switch', () => {
    expect(src('main.tsx')).toMatch(/FEATURES\.aiAssistant && <Route path=\{FEATURE_ROUTES\.mcpProduct\} element=\{<ProductPage product="mcp" \/>\}/);
    // CIV-4543: the old address keeps working, on the same switch.
    expect(src('main.tsx')).toMatch(/FEATURES\.aiAssistant && <Route path=\{FEATURE_ROUTES\.studioAi\} element=\{<Navigate to=\{FEATURE_ROUTES\.mcpProduct\} replace \/>\}/);
    expect(src('pages/AboutPage.tsx')).toMatch(/FEATURES\.aiAssistant && <section/);
    expect(src('../shared/rules/flags.ts')).toMatch(/aiAssistant: AI_ASSISTANT_ENABLED/);
  });

  it('is hidden in the public build (dev server only, like For Planners)', () => {
    expect(src('../shared/rules/flags.ts')).toMatch(/export const AI_ASSISTANT_ENABLED = typeof import\.meta !== 'undefined' && !!import\.meta\.env && !!import\.meta\.env\.DEV;/);
  });

  it('types no words of its own: every line comes from AI_ASSISTANT_COPY', () => {
    // Arrows (=>) and comparisons are code, not page text, so they're dropped before looking for typed words.
    const page = src('pages/ProductPage.tsx').replace(/\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/g, '').replace(/=>|[<>]=?\s*\d/g, '');
    expect(page).not.toMatch(/>\s*[A-Za-z][^<{]*</);
    expect(page).not.toMatch(/(?:title|text|intro)="[^"]+"/);
  });
});

// CIV-4220: the tested-AIs card names the app the questions were asked in (the tally's own name), read from
// MCP_TEST_TALLY, never typed on the page. CIV-4287: only apps that qualify to be named, and no card while none does.
describe('the AI assistant page tested-AIs card (CIV-4220, CIV-4287)', () => {
  it('takes each app name straight from the qualifying apps, and drops the card while there are none', () => {
    const page = src('pages/ProductPage.tsx');
    expect(page).toMatch(/const testedApps = appsForStudioPage\(\);/);
    expect(page).toMatch(/testedApps\.map\(a => \(\{ app: a\.app,/);
    expect(page).toMatch(/const tested = testedApps\.length \? AI_ASSISTANT_COPY\.tested\(.*\) : null;/);
    expect(page).not.toMatch(/'Claude Code'|'Claude'|'Gemini'|'Codex'/);
  });
});
