// CIV-4850: atlas-studio-dev reloads its code when main moves, but never mid-call and never before the session is set up.
import { describe, expect, it } from 'vitest';
import { REPLAY_ID, ReloadGate, withListChanged } from './devReload';

describe('ReloadGate', () => {
  it('waits for a wanted reload until the session is set up and no call is open', () => {
    const g = new ReloadGate();
    g.want();
    expect(g.ready()).toBe(false); // no initialize yet: nothing to replay
    g.fromChat({ jsonrpc: '2.0', id: 0, method: 'initialize', params: {} });
    expect(g.ready()).toBe(false); // initialize is still waiting for its answer
    expect(g.fromServer({ jsonrpc: '2.0', id: 0, result: {} })).toBe(true);
    g.fromChat({ jsonrpc: '2.0', method: 'notifications/initialized' });
    expect(g.ready()).toBe(true);
    g.fromChat({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'list_agencies' } });
    expect(g.ready()).toBe(false); // a call is open
    g.fromServer({ jsonrpc: '2.0', id: 7, result: {} });
    expect(g.ready()).toBe(true);
    g.done();
    expect(g.ready()).toBe(false);
    expect(g.initialized?.method).toBe('notifications/initialized');
  });

  it('swallows the answer to the replayed initialize and does not count a server request as an answer', () => {
    const g = new ReloadGate();
    g.fromChat({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
    g.fromChat({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
    expect(g.fromServer({ jsonrpc: '2.0', id: 2, method: 'ping' })).toBe(true);
    g.fromServer({ jsonrpc: '2.0', id: 1, result: {} });
    g.want();
    expect(g.ready()).toBe(false); // tools/list (id 2) is still open
    expect(g.fromServer({ jsonrpc: '2.0', id: REPLAY_ID, result: {} })).toBe(false); // the replay's answer never reaches the chat
  });
});

describe('withListChanged', () => {
  it('tells the chat the tool list can change, keeping the rest of the answer', () => {
    const m = withListChanged({ jsonrpc: '2.0', id: 0, result: { protocolVersion: 'x', capabilities: { tools: {}, logging: {} } } });
    expect(m.result).toEqual({ protocolVersion: 'x', capabilities: { tools: { listChanged: true }, logging: {} } });
  });
  it('leaves an answer without tools alone', () => {
    const m = { jsonrpc: '2.0', id: 3, result: { content: [] } };
    expect(withListChanged(m)).toBe(m);
  });
});
