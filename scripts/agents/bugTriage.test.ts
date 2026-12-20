import { describe, expect, it } from 'vitest';
import {
  applyDecision,
  CHAT_LABELS,
  DECISION_SCHEMA,
  SCOPE_CLASSES,
  ANSWER_TOOL,
  UNSEEN_MATCH_WARNING,
  checkDecision,
  findSyncedItem,
  githubComment,
  marker,
  matchComment,
  newItemDescription,
  syncedDescription,
  type Decision,
  type Seen,
} from './bug-triage';

const issue = { number: 2200, url: 'https://github.com/Transit-Atlas/Atlas/issues/2200' };
const base: Decision = {
  decision: 'new',
  match_linear: null,
  match_github: [],
  chat_label: 'Chat: Data',
  scope_class: 'Single agency',
  scope_note: 'TTC only',
  title: ' TTC 501 shows every 10 at night ',
  summary: 'The reporter sees every 10. Atlas says every 30 after 1 AM.',
};
const seen = (linear: string[] = [], github: number[] = []): Seen => ({ linear: new Set(linear), github: new Set(github) });

describe('checkDecision', () => {
  it('accepts a new item and trims the title', () => {
    expect(checkDecision(base, seen(), 2200).title).toBe('TTC 501 shows every 10 at night');
  });

  it('files a match naming an item no search returned as new, with a warning', () => {
    const d = checkDecision({ ...base, decision: 'match', match_linear: 'CIV-1', match_github: [1999] }, seen(['CIV-2'], [1999]), 2200);
    expect(d.decision).toBe('new');
    expect(d.match_linear).toBeNull();
    expect(d.match_github).toEqual([]);
    expect(d.warning).toBe(UNSEEN_MATCH_WARNING);
    // A match with no Linear item at all downgrades the same way.
    expect(checkDecision({ ...base, decision: 'match', match_linear: null }, seen(['CIV-2']), 2200).warning).toBe(UNSEEN_MATCH_WARNING);
    // A searched match and a plain new item carry no warning.
    expect(checkDecision({ ...base, decision: 'match', match_linear: 'CIV-2' }, seen(['CIV-2']), 2200).warning).toBeUndefined();
    expect(checkDecision(base, seen(), 2200).warning).toBeUndefined();
  });

  it('keeps only earlier GitHub issues that a search returned, never the issue itself', () => {
    const d = checkDecision({ ...base, decision: 'match', match_linear: 'CIV-2', match_github: [2200, 1999, 7] }, seen(['CIV-2'], [1999, 2200]), 2200);
    expect(d.match_github).toEqual([1999]);
    expect(d.match_linear).toBe('CIV-2');
  });

  it('drops match_linear on a new item', () => {
    expect(checkDecision({ ...base, match_linear: 'CIV-2' }, seen(['CIV-2']), 2200).match_linear).toBeNull();
  });

  it('drops every match target on a new item, searched or not', () => {
    const d = checkDecision({ ...base, match_linear: 'CIV-2', match_github: [1999] }, seen(['CIV-2'], [1999]), 2200);
    expect(d.decision).toBe('new');
    expect(d.match_linear).toBeNull();
    expect(d.match_github).toEqual([]);
  });

  it('refuses markup or JSON pieces that leaked into a text field (CIV-4060, CIV-4062)', () => {
    const leaked = "Earlier reports are closed. I found nothing concrete to fix.}}</parameter>Wait, that last line is malformed. Correcting below.{";
    expect(() => checkDecision({ ...base, summary: leaked }, seen(), 2200)).toThrow('markup in summary');
    expect(() => checkDecision({ ...base, title: 'TTC 501 <b>wrong</b>' }, seen(), 2200)).toThrow('markup in title');
    expect(() => checkDecision({ ...base, scope_note: '```TTC```' }, seen(), 2200)).toThrow('markup in scope_note');
    // Plain prose with a less-than sign or a range stays fine.
    expect(checkDecision({ ...base, summary: 'Atlas says every 10 (< 15) from 7–11 PM.' }, seen(), 2200).summary).toContain('< 15');
  });

  it('rejects a Chat label or scope outside the lists', () => {
    expect(() => checkDecision({ ...base, chat_label: 'Chat: Marketing' as Decision['chat_label'] }, seen(), 2200)).toThrow('bad chat label');
    expect(() => checkDecision({ ...base, scope_class: 'Everything' as Decision['scope_class'] }, seen(), 2200)).toThrow('bad scope class');
    expect(() => checkDecision(null, seen(), 2200)).toThrow('no decision');
  });
});

describe('texts', () => {
  it('starts a new item with the Scope line and carries the rerun marker', () => {
    const text = newItemDescription(base, issue);
    expect(text.split('\n')[0]).toBe('Scope: Single agency: TTC only');
    expect(text).toContain(issue.url);
    expect(text).toContain(marker(2200));
  });

  it('match comment names the issue and the marker', () => {
    const text = matchComment({ ...base, match_github: [1999] }, issue);
    expect(text).toContain('#2200');
    expect(text).toContain('Transit-Atlas/Atlas-Internal#1999');
    expect(text).toContain(marker(2200));
  });

  it('public comment is one line naming the item, no summary text', () => {
    expect(githubComment({ ...base, decision: 'match', match_github: [1999] }, 'CIV-2')).toBe('Same as CIV-2');
    expect(githubComment(base, 'CIV-3')).toBe('Filed as CIV-3');
  });

  it('synced item keeps the sync text under the report', () => {
    const text = syncedDescription(base, issue, 'Synced body');
    expect(text.split('\n')[0]).toBe('Scope: Single agency: TTC only');
    expect(text).toContain(marker(2200));
    expect(text.endsWith('---\n\nSynced body')).toBe(true);
    expect(syncedDescription(base, issue, '  ')).toBe(newItemDescription(base, issue));
  });

  it('the answer tool carries the decision schema', () => {
    expect(ANSWER_TOOL.schema).toBe(DECISION_SCHEMA);
  });

  it('schema enums are the shared lists', () => {
    expect(DECISION_SCHEMA.properties.chat_label.enum).toEqual([...CHAT_LABELS]);
    expect(DECISION_SCHEMA.properties.scope_class.enum).toEqual([...SCOPE_CLASSES]);
  });
});

describe('findSyncedItem', () => {
  const gh = { url: issue.url, title: 'TTC 501 wrong' };
  const full = (identifier: string) => ({ id: `uuid-${identifier}`, identifier, description: 'synced' });
  const noSleep = async () => {};

  it('waits for the sync to land, then finds the item by its GitHub link', async () => {
    let calls = 0;
    const linear = {
      issuesForUrl: async () => (++calls < 3 ? [] : [{ id: 'x', identifier: 'CIV-9' }]),
      searchIssues: async () => [],
      getIssue: async (id: string) => full(id),
    };
    const hit = await findSyncedItem(linear as never, gh, { sleep: noSleep });
    expect(hit).toEqual({ id: 'uuid-CIV-9', identifier: 'CIV-9', description: 'synced' });
    expect(calls).toBe(3);
  });

  it('falls back to an exact CIV title match, and gives up after the tries', async () => {
    const byTitle = {
      issuesForUrl: async () => [],
      searchIssues: async () => [
        { identifier: 'CIV-1', title: 'TTC 501 wrong at night', url: '', state: 'Todo' },
        { identifier: 'CIV-8', title: 'TTC 501 wrong', url: '', state: 'Triage' },
      ],
      getIssue: async (id: string) => full(id),
    };
    expect((await findSyncedItem(byTitle as never, gh, { sleep: noSleep }))?.identifier).toBe('CIV-8');

    let tries = 0;
    const none = { issuesForUrl: async () => (tries++, []), searchIssues: async () => [], getIssue: async () => full('x') };
    expect(await findSyncedItem(none as never, gh, { tries: 3, sleep: noSleep })).toBeNull();
    expect(tries).toBe(3);
  });
});

describe('applyDecision writes', () => {
  const ghIssue = { ...issue, title: 'TTC 501 wrong', body: '', comments: [] };
  const synced = { id: 'uuid-CIV-9', identifier: 'CIV-9', description: 'Synced body' };
  const fakeLinear = (calls: string[]) => ({
    getIssue: async (id: string) => {
      calls.push(`getIssue:${id}`);
      return { id: `uuid-${id}`, identifier: id, description: '' };
    },
    addComment: async (id: string) => {
      calls.push(`comment:${id}`);
    },
    markDuplicate: async (id: string, canonicalId: string) => {
      calls.push(`duplicate:${id}->${canonicalId}`);
    },
    updateIssue: async (id: string) => {
      calls.push(`update:${id}`);
    },
    createIssue: async (input: { title: string }) => {
      calls.push(`create:${input.title}`);
      return { id: 'uuid-CIV-99', identifier: 'CIV-99', url: '' };
    },
  });

  it('a steered match on an unsearched item writes only to this issue synced item, or files new', async () => {
    // Stranger text steers the answer to name CIV-1234 (never searched) plus GitHub #1999 and itself.
    const steered = { ...base, decision: 'match', match_linear: 'CIV-1234', match_github: [1999, 2200] } as Decision;
    const d = checkDecision(steered, seen(['CIV-2'], [1999]), 2200);
    expect(d.decision).toBe('new');

    const withSynced: string[] = [];
    expect(await applyDecision(fakeLinear(withSynced) as never, d, ghIssue, synced)).toBe('CIV-9');
    expect(withSynced).toEqual(['update:uuid-CIV-9']);

    const withoutSynced: string[] = [];
    expect(await applyDecision(fakeLinear(withoutSynced) as never, d, ghIssue, null)).toBe('CIV-99');
    expect(withoutSynced).toEqual(['create:TTC 501 shows every 10 at night']);
  });

  it('a searched match comments on the earlier item but only ever updates the synced item', async () => {
    const d = checkDecision({ ...base, decision: 'match', match_linear: 'CIV-2', match_github: [1999] }, seen(['CIV-2'], [1999]), 2200);
    const calls: string[] = [];
    expect(await applyDecision(fakeLinear(calls) as never, d, ghIssue, synced)).toBe('CIV-2');
    // No update, relabel or close of CIV-2: one comment there, and the synced item alone is marked duplicate.
    expect(calls).toEqual(['getIssue:CIV-2', 'comment:uuid-CIV-2', 'duplicate:uuid-CIV-9->uuid-CIV-2', 'update:uuid-CIV-9']);
  });
});
