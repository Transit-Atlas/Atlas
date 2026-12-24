import { PRODUCT_CARD_LINKS } from '../../../shared/noticeCopy';
import { PRODUCT_CARDS } from '../productCards';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  ABOUT_CLOSER_HEADING, ABOUT_HEADLINE, ABOUT_ANY_TIME_CARD, ABOUT_BORDERS_CARD, ABOUT_COMPARE_CARD, ABOUT_RESEARCH_HEADING, AI_ASSISTANT_COPY, DATA_SOURCE_TITLE,
  LIVE_PRODUCT_COPY, PLANNERS_COPY, RESEARCHERS_COPY, dataSourceText, aboutHeadline, aboutIntro,
} from '../../../shared/noticeCopy';
import { PRODUCT_NAMES } from '../../../shared/pageNames';
import { FEATURE_NAMES, PAGE_NAMES } from '../../../shared/pageNames';
import { LIVE_MAP_TITLE } from '../../../shared/liveWording';
import { RESEARCH_STORIES } from '../../../shared/researchStories';

// CIV-4304, Ryan 2026-12-06: "should we centralize the wording we use in all these marketing style cards essentially to
// avoid this shit". Every marketing card's words live in shared/noticeCopy/marketingCards.ts; this guard fails on
// (1) a page or feature name typed there instead of taken from shared/pageNames.ts, and (2) setup or planning jargon in
// any marketing card. PENDING lists what is on the page today and gets reworded in CIV-4304's review (or CIV-4287's);
// it must match exactly, so a fixed entry has to come off the list too.

const ROOT = join(__dirname, '../../..');
const CARDS_FILE = 'shared/noticeCopy/marketingCards.ts';
const INVENTORY_FILE = 'shared/featureInventory.ts';
const INVENTORY_WORDING_START = '// ---- Each feature\'s wording';
const INVENTORY_WORDING_END = 'type WayKey<';

/** Single words that are also everyday title-case words ("One Map", "About"), so they can't be told apart from a name. */
const TOO_COMMON = new Set<string>([PAGE_NAMES.map, PAGE_NAMES.about, PAGE_NAMES.betaLink, PAGE_NAMES.termsLink, PAGE_NAMES.privacyLink]);
const NAMES = [...new Set([...Object.values(PAGE_NAMES), ...Object.values(FEATURE_NAMES), LIVE_MAP_TITLE])].filter(n => !TOO_COMMON.has(n));

/** The file's string literals as typed: comments and ${...} interpolations removed, import paths skipped. */
function typedLiterals(source: string): string[] {
  const code = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
  const literals = [...code.matchAll(/'([^'\n]*)'|`([^`]*)`/g)].map(m => (m[1] ?? m[2]).replace(/\$\{[^}]*\}/g, ' '));
  return literals.filter(l => !l.startsWith('.') && l.trim());
}

/** A name in a literal. A one-word name at the start of a sentence ("Compare cities") reads as an ordinary word, so it's skipped. */
function namesIn(literal: string): string[] {
  return NAMES.filter(name => {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const lead = name.includes(' ') ? '' : '(?<!^)(?<![.?!“]\\s)';
    return new RegExp(`${lead}(?<![\\w’])${escaped}(?![\\w’])`).test(literal.trim());
  });
}

/** Every marketing card's words, by where they live. */
const CARD_STRINGS: Record<string, string> = {
  ABOUT_HEADLINE, ABOUT_CLOSER_HEADING, ABOUT_RESEARCH_HEADING, DATA_SOURCE_TITLE,
  // CIV-5753: both versions of the About hero, with and without Live.
  'aboutHeadline(true)': aboutHeadline(true), 'aboutHeadline(false)': aboutHeadline(false), 'aboutIntro(true)': aboutIntro(true), 'aboutIntro(false)': aboutIntro(false),
  dataSourceText: dataSourceText('100', 'Canada'),
  ...Object.fromEntries([ABOUT_BORDERS_CARD, ABOUT_COMPARE_CARD, ABOUT_ANY_TIME_CARD].flatMap((c, i) => [[`about big card ${i} title`, c.title], [`about big card ${i} body`, c.body]])),
  'PLANNERS_COPY.intro': PLANNERS_COPY.intro, 'PLANNERS_COPY.demo': PLANNERS_COPY.demo, 'RESEARCHERS_COPY.demo': RESEARCHERS_COPY.demo,
  'AI_ASSISTANT_COPY.intro': AI_ASSISTANT_COPY.intro, 'AI_ASSISTANT_COPY.access': AI_ASSISTANT_COPY.access,
  'LIVE_PRODUCT_COPY.intro': LIVE_PRODUCT_COPY.intro, 'LIVE_PRODUCT_COPY.demo': LIVE_PRODUCT_COPY.demo,
  ...Object.fromEntries(Object.entries({
    ...Object.fromEntries(Object.entries(PLANNERS_COPY.cards).map(([k, c]) => [`PLANNERS_COPY.cards.${k}`, c])),
    ...Object.fromEntries(Object.entries(RESEARCHERS_COPY.cards).map(([k, c]) => [`RESEARCHERS_COPY.cards.${k}`, c])),
    ...Object.fromEntries(Object.entries(AI_ASSISTANT_COPY.cards).map(([k, c]) => [`AI_ASSISTANT_COPY.cards.${k}`, c])),
    ...Object.fromEntries(Object.entries(LIVE_PRODUCT_COPY.cards).map(([k, c]) => [`LIVE_PRODUCT_COPY.cards.${k}`, c])),
    'AI_ASSISTANT_COPY.coverage': AI_ASSISTANT_COPY.coverage('100'),
  }).flatMap(([key, c]) => [[`${key}.title`, c.title], [`${key}.text`, c.text]])),
  'AI_ASSISTANT_COPY.aboutCard.title': AI_ASSISTANT_COPY.aboutCard.title,
  'AI_ASSISTANT_COPY.aboutCard.text': AI_ASSISTANT_COPY.aboutCard.text,
  'AI_ASSISTANT_COPY.aboutCard.link': AI_ASSISTANT_COPY.aboutCard.link,
  ...Object.fromEntries(RESEARCH_STORIES.flatMap(s => (['cardTitle', 'cardBody', 'cardLink'] as const).map(f => [`${s.path} ${f}`, s[f]]))),
};

/** Words a rider wouldn't know, from setup and transit planning. */
const JARGON = /\b(headways?|span|gtfs|bunch(?:ed|ing)|connectors?|mcp|api|endpoints?|pmtiles|geojson|cadence|deadhead)\b/gi;

/** On the page today, still waiting on review. Must match exactly. */
const PENDING_NAMES: string[] = [];
const PENDING_JARGON = [
  'LIVE_PRODUCT_COPY.cards.gaps.title: bunching', // not pending: Ryan approved it word for word (CIV-4301, 2026-12-06)
];

describe('marketing card words (CIV-4304)', () => {
  it('takes every page and feature name from shared/pageNames.ts, never typing one', () => {
    // CIV-5327: the feature cards' words moved to the feature inventory's wording section; it is read too.
    const inventory = readFileSync(join(ROOT, INVENTORY_FILE), 'utf8');
    const wording = inventory.slice(inventory.indexOf(INVENTORY_WORDING_START), inventory.indexOf(INVENTORY_WORDING_END));
    expect(wording.length).toBeGreaterThan(1000);
    const typed = typedLiterals(readFileSync(join(ROOT, CARDS_FILE), 'utf8') + wording);
    expect(typed.length).toBeGreaterThan(20);
    const hits = typed.flatMap(l => namesIn(l).map(n => `${l.trim()}: ${n}`));
    expect(hits.sort()).toEqual([...PENDING_NAMES].sort());
  });

  it('keeps setup and planning jargon out of every marketing card', () => {
    const hits = Object.entries(CARD_STRINGS).flatMap(([key, text]) => [...new Set([...text.matchAll(JARGON)].map(m => m[1].toLowerCase()))].map(w => `${key}: ${w}`));
    expect(hits.sort()).toEqual([...PENDING_JARGON].sort());
  });

  it('catches what it is meant to catch', () => {
    expect(namesIn('Open the Fleet page')).toEqual([PAGE_NAMES.studioVehicles]);
    expect(namesIn('See it in Studio first')).toEqual([PAGE_NAMES.studio]);
    expect(namesIn('Compare cities side by side')).toEqual([]);
    expect(namesIn('Every Agency on One Map')).toEqual([]);
    expect(typedLiterals("const a = `Explore Our ${PAGE_NAMES.research}`; // Research\nconst b = 'x';")).toEqual(['Explore Our  ', 'x']);
    expect('every 10 min headway'.match(JARGON)).toEqual(['headway']);
  });
});

// Ryan, 2026-12-07 (CIV-4364): "like just no : or ; in themarketing cards". A clock time ("7:37 AM") is not a colon.
describe('marketing cards have no colons or semicolons (CIV-4364)', () => {
  it.each(Object.entries(CARD_STRINGS))('%s', (_key, text) => {
    expect(String(text).replace(/\d:\d\d/g, '')).not.toMatch(/[:;]/);
  });
});

// CIV-5713 (Ryan, 2026-12-14, on the AI tool page's What You Can Ask card: "the fact we ever said "except 26 agencies whose
// data terms don't allow Atlas to pass their data on to other tools" in a actual marketing card is insane"): no marketing
// card names agencies left out, or data terms. The Docs, the legal pages and the tool's own answers may still say it.
const LEFT_OUT = /data terms|terms (?:don|do not|of use)|licen[cs]e|left out|exclu(?:de|sion)|except\b[^.]{0,40}\bagenc|pass (?:their|its) data|redistribut|(?:not|n’t|n't) allow/i;

describe('marketing cards never mention left-out agencies or data terms (CIV-5713)', () => {
  it('every card string, as shown', () => {
    const hits = Object.entries(CARD_STRINGS).filter(([, text]) => LEFT_OUT.test(String(text))).map(([key]) => key);
    expect(hits).toEqual([]);
  });

  it('every string typed in the cards file and the inventory wording', () => {
    const inventory = readFileSync(join(ROOT, INVENTORY_FILE), 'utf8');
    const wording = inventory.slice(inventory.indexOf(INVENTORY_WORDING_START), inventory.indexOf(INVENTORY_WORDING_END));
    const hits = typedLiterals(readFileSync(join(ROOT, CARDS_FILE), 'utf8') + wording).filter(l => LEFT_OUT.test(l));
    expect(hits).toEqual([]);
  });

  it('catches what it is meant to catch', () => {
    expect(LEFT_OUT.test('except 26 agencies whose data terms don’t allow Atlas to pass their data on to other tools')).toBe(true);
    expect(LEFT_OUT.test('Every Agency on the Map, With a Few Exceptions')).toBe(false);
    expect(LEFT_OUT.test('Answers cover most of the 1,200 agencies on the Atlas map.')).toBe(false);
  });
});

// CIV-5753 (Ryan, 2026-12-14: "scheduled" "ignores that we have live data too"): where Live shows, the About hero covers both
// sources and scopes Live to the agencies it records; where it doesn't, the hero names no Live at all.
describe('the About hero covers Live only where Live shows (CIV-5753)', () => {
  it('with Live: schedules for every route, Live only for the agencies it records', () => {
    const line = aboutIntro(true);
    expect(line).toContain(PRODUCT_NAMES.live);
    expect(line).toMatch(/for the agencies Atlas Live records/);
    expect(line).not.toMatch(/every agency Atlas Live|all agencies/i);
  });
  // CIV-5753 veto (Ryan: "LMFAO OMFG "and for the agenvcies atlas live records""): the headline is short and carries no
  // qualifier; scope goes in the line under it. The limit is Ryan's (2026-12-15, in the Questions chat, on the length: "I think
  // 11 is ok - it's not the 23 word one"); the earlier "at most 8" was Editorial's reading of "a few words", never his number.
  // Ryan picked his own 10-word line (CIV-5753); any later headline must fit in 11 too.
  const MAX_HEADLINE_WORDS = 11;
  it('the headline is short, with no qualifier clause', () => {
    for (const line of [aboutHeadline(true), aboutHeadline(false)]) {
      expect(line.split(/\s+/).length).toBeLessThanOrEqual(MAX_HEADLINE_WORDS);
      expect(line).not.toMatch(/for the agencies|\bLive\b|, where /);
    }
  });
  it('without Live: no Live in the hero', () => {
    for (const line of [aboutHeadline(false), aboutIntro(false)]) expect(line).not.toMatch(/\bLive\b|ran late/);
  });
});

// CIV-5790 (Ryan, twice: ""about" on all3 is not much better"): the Live, Studio and MCP card links say what you do with the
// tool; no "About X" or "Learn more" comes back.
describe('product card links say what you do with each tool (CIV-5790)', () => {
  it.each(Object.entries(PRODUCT_CARD_LINKS))('%s', (_k, link) => {
    expect(link).not.toMatch(/^About\b|Learn more/i);
    expect(link.split(/\s+/).length).toBeLessThanOrEqual(5);
  });
  it('the cards read them', () => {
    for (const k of ['live', 'studio', 'mcp'] as const) expect(PRODUCT_CARDS[k].link).toBe(PRODUCT_CARD_LINKS[k]);
  });
});

// CIV-5811 (Ryan, on "the way you'd ask a colleague": "not the way you'd ask a colleague because the MCP is smarter"): the
// cards never compare asking an AI tool to asking a person. (Sending a colleague a map link is fine.)
describe('marketing cards never compare the AI tool to a colleague (CIV-5811)', () => {
  const ASK_LIKE_A_PERSON = /\bask(?:ing)? (?:a|your) (?:colleague|coworker|co-worker|expert|friend)\b|\byou[’']d ask\b/i;
  it('no such comparison in the cards or the feature wording', () => {
    const files = [CARDS_FILE, INVENTORY_FILE];
    const hits = files.flatMap(f => readFileSync(join(ROOT, f), 'utf8').split('\n')
      .filter(l => !/^\s*\/\//.test(l) && ASK_LIKE_A_PERSON.test(l)).map(l => `${f}: ${l.trim().slice(0, 80)}`));
    expect(hits).toEqual([]);
  });
  it('catches what it is meant to catch', () => {
    expect(ASK_LIKE_A_PERSON.test('Ask the way you’d ask a colleague')).toBe(true);
    expect(ASK_LIKE_A_PERSON.test('Send a colleague the exact map you’re looking at.')).toBe(false);
  });
});

// CIV-6351: Ryan picked the public hero line, word for word (2026-12-18): "Every agency's schedule, on one map." It shows where Live
// is off (the public site); beta and dev, with Live on, keep his earlier line.
describe('the public hero line is Ryan\'s pick (CIV-6351)', () => {
  it('reads his words with Live off, and his earlier line with Live on', () => {
    expect(aboutHeadline(false)).toBe('Every agency’s schedule, on one map.');
    expect(aboutHeadline(true)).toBe('There’s the schedule. Then there’s what happens on the street.');
  });
});
