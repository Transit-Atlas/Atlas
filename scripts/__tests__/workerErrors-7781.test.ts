import { describe, expect, it } from 'vitest';
import { workerCpu, workerCpuLines, workerErrorLines, workerHourLines, workerHours, workerRuns, type WorkerRuns } from '../ops/workerErrors';

const run = (worker: string, status: string, hour: string, requests: number, date = '2026-12-27'): WorkerRuns => ({ worker, status, date, hour, requests });
const hours = (at: Record<number, number>) => Array.from({ length: 24 }, (_, h) => at[h] ?? 0).join(' ');

describe('Worker failures in the daily check (CIV-7781)', () => {
  it('gives each Atlas Worker its runs and its failures by kind, day and hour, and names those over a limit', () => {
    const rows = [
      run('atlas-live-read', 'success', '13', 1_200), run('atlas-live-read', 'clientDisconnected', '13', 5),
      run('atlas-live-read', 'exceededMemory', '13', 2), run('atlas-live-read', 'exceededMemory', '22', 1), run('atlas-live-read', 'exceededMemory', '03', 4, '2026-12-26'),
      run('atlas-live-recorder', 'success', '00', 60), run('atlas-live-recorder', 'scriptThrewException', '00', 1),
    ];
    expect(workerErrorLines(rows, '2026-12-26', '2026-12-27')).toEqual([
      'Workers from 2026-12-26 to 2026-12-27:',
      '  atlas-live-read: 1,212 runs, 7 failed',
      `    exceededMemory on 2026-12-26: 4; by hour, 00 to 23: ${hours({ 3: 4 })}`,
      `    exceededMemory on 2026-12-27: 3; by hour, 00 to 23: ${hours({ 13: 2, 22: 1 })}`,
      '  atlas-live-recorder: 61 runs, 1 failed',
      `    scriptThrewException on 2026-12-27: 1; by hour, 00 to 23: ${hours({ 0: 1 })}`,
      '  Over a limit: atlas-live-read',
    ]);
  });
  it('counts a kind it has never seen as a failure', () => {
    expect(workerErrorLines([run('atlas-studio-mcp', 'somethingNew', '01', 1)], '2026-12-27', '2026-12-27')[1]).toBe('  atlas-studio-mcp: 1 runs, 1 failed');
  });
  it('names no Worker of another project, since the log is public', () => {
    const lines = workerErrorLines([run('atlas-live-read', 'success', '01', 1), run('someone-elses', 'exceededCpu', '01', 9)], '2026-12-27', '2026-12-27');
    expect(lines.join('\n')).not.toContain('someone');
    expect(lines.at(-1)).toBe('  Cloudflare marked no run as over a limit.');
  });
  it('says a failure may be missing when the answer was cut short', () => {
    const lines = workerErrorLines(Array.from({ length: 10_000 }, () => run('atlas-live-read', 'success', '01', 1)), '2026-12-27', '2026-12-27');
    expect(lines[0]).toContain('a failure may be missing');
    expect(lines.at(-1)).toBe('  Cloudflare marked no run as over a limit in the rows it gave.');
  });
  it('says when Cloudflare gave no runs, instead of saying all is well', () => {
    expect(workerErrorLines([], '2026-12-27', '2026-12-27')).toEqual(['Workers on 2026-12-27: Cloudflare gave no runs.']);
  });
  it('reads whole UTC days, by hour', async () => {
    const asked: Record<string, unknown>[] = [];
    const graphql = async <T>(_: string, v: Record<string, unknown>) => { asked.push(v); return { viewer: { accounts: [{ workersInvocationsAdaptive: [{ sum: { requests: 3 }, dimensions: { scriptName: 'atlas-live-read', status: 'success', datetimeHour: '2026-12-27T13:00:00Z' } }] }] } } as T; };
    expect(await workerRuns(graphql, 'acct', '2026-12-21', '2026-12-27')).toEqual([run('atlas-live-read', 'success', '13', 3)]);
    expect(asked).toEqual([{ a: 'acct', from: '2026-12-21T00:00:00Z', to: '2026-12-27T23:59:59Z', w: 'atlas-%' }]);
    await expect(workerRuns((async () => ({ viewer: { accounts: [] } })) as never, 'acct', '2026-12-27', '2026-12-27')).rejects.toThrow('no figures');
  });
});

describe("A day's Worker runs by hour (CIV-7779)", () => {
  it("adds each Atlas Worker's runs and the requests they made, hour by hour, and names no other project's", async () => {
    const got = (scriptName: string, hour: string, requests: number, subrequests: number) => ({ sum: { requests, subrequests }, dimensions: { scriptName, datetimeHour: `2026-12-27T${hour}:00:00Z` } });
    const graphql = (async () => ({ viewer: { accounts: [{ workersInvocationsAdaptive: [got('atlas-studio-mcp', '10', 5, 40), got('atlas-studio-mcp', '10', 1, 2), got('atlas-studio-mcp', '23', 2, 9), got('someone-elses', '10', 7, 7)] }] } })) as never;
    expect(workerHourLines(await workerHours(graphql, 'acct', '2026-12-27'), '2026-12-27')).toEqual([
      expect.stringMatching(/^Workers by hour on 2026-12-27, 00 to 23 \(UTC\)\. The requests are Cloudflare's subrequests/),
      `  atlas-studio-mcp runs: 8; ${hours({ 10: 6, 23: 2 })}`,
      `  atlas-studio-mcp requests they made: 51; ${hours({ 10: 42, 23: 9 })}`,
    ]);
    expect(workerHourLines([], '2026-12-27')).toEqual(['Workers by hour on 2026-12-27: Cloudflare gave no runs.']);
  });
});

describe("Each Worker's computing time by day (CIV-8047)", () => {
  it("gives a Worker's seconds a day and milliseconds a run, oldest day first, and names no other project's", async () => {
    const got = (scriptName: string, date: string, requests: number, cpuTimeUs: number) => ({ sum: { requests, cpuTimeUs }, dimensions: { scriptName, date } });
    const asked: string[] = [];
    const graphql = (async (q: string) => { asked.push(q); return { viewer: { accounts: [{ workersInvocationsAdaptive: [got('atlas-live-recorder', '2026-12-31', 1_440, 144_000_000), got('atlas-live-recorder', '2026-12-30', 1_440, 288_000_000), got('someone-elses', '2026-12-30', 1, 9)] }] } }; }) as never;
    expect(workerCpuLines(await workerCpu(graphql, 'acct', '2026-12-30', '2026-12-31'), '2026-12-30', '2026-12-31')).toEqual([
      "Workers' computing time from 2026-12-30 to 2026-12-31 (UTC), in seconds, and milliseconds a run:",
      '  atlas-live-recorder: 2026-12-30 288 s, 200.0 ms; 2026-12-31 144 s, 100.0 ms',
    ]);
    expect(asked[0]).toContain('sum{requests cpuTimeUs}');
    expect(workerCpuLines([], '2026-12-31', '2026-12-31')).toEqual(["Workers' computing time on 2026-12-31: Cloudflare gave no runs."]);
  });
});
