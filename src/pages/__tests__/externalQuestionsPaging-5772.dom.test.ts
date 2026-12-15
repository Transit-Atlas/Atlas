import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useExternalQuestions } from '../mcp/McpExternalQuestions';

// CIV-5772 (Ryan's spec: "listing every asked question"): the Questions page reads the External questions a page at a time.
// Critic: Show more once appended the first page twice and dropped the second; a failed page left a dead button.
const q = (n: number) => ({ at: `2026-12-${String(30 - n).padStart(2, '0')}T10:00:00Z`, tester: 'A', question: `Q${n}`, calls: 1 });
const answer = (body: unknown) => Promise.resolve({ json: () => Promise.resolve(body) } as Response);

describe('the External questions, a page at a time (CIV-5772)', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('Show more adds the next page once, in order, and stops when no more follow', async () => {
    const fetchMock = vi.fn((url: string) => answer(url.endsWith('offset=0')
      ? { available: true, questions: [q(1), q(2)], more: true }
      : { available: true, questions: [q(3)], more: false }));
    vi.stubGlobal('fetch', fetchMock);
    const { result } = renderHook(() => useExternalQuestions());
    await waitFor(() => expect(result.current.data?.map(r => r.question)).toEqual(['Q1', 'Q2']));
    expect(result.current.more).toBe(true);
    act(() => result.current.showMore());
    await waitFor(() => expect(result.current.data?.map(r => r.question)).toEqual(['Q1', 'Q2', 'Q3']));
    expect(fetchMock.mock.calls.map(c => c[0])).toEqual([expect.stringMatching(/offset=0$/), expect.stringMatching(/offset=2$/)]);
    expect(result.current.more).toBe(false);
  });

  it('a failed page keeps the rows, says so, and Show more tries it again', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn((url: string) => (url.endsWith('offset=0')
      ? answer({ available: true, questions: [q(1)], more: true })
      : fail ? Promise.reject(new Error('down')) : answer({ available: true, questions: [q(2)], more: false }))));
    const { result } = renderHook(() => useExternalQuestions());
    await waitFor(() => expect(result.current.data).toHaveLength(1));
    act(() => result.current.showMore());
    await waitFor(() => expect(result.current.moreFailed).toBe(true));
    expect(result.current.data).toHaveLength(1);
    expect(result.current.more).toBe(true);
    fail = false;
    act(() => result.current.showMore());
    await waitFor(() => expect(result.current.data?.map(r => r.question)).toEqual(['Q1', 'Q2']));
  });

  it('a server from before paging (no "more") shows one page and no button', async () => {
    vi.stubGlobal('fetch', vi.fn(() => answer({ available: true, questions: [q(1), q(2)] })));
    const { result } = renderHook(() => useExternalQuestions());
    await waitFor(() => expect(result.current.data).toHaveLength(2));
    expect(result.current.more).toBe(false);
  });
});
