/**
 * CIV-2914 (#1804; Ryan, 2026-11-24: "MAKE THE LIVE PAGE READ THE CLOUD DATA"): Live and the MCP read the cloud, never
 * files on this Mac. This guard fails when an app, Live or MCP reader picks up a Mac path (tmp/, _live-data, the local
 * API at localhost:5001 or /api/live-*) or a filesystem import. The only exceptions are listed below, each with its
 * reason: opt-in test folders behind an environment variable, the read-only key and credentials files, the committed
 * agency registry, and code that runs in the cloud jobs. It also checks that the private-bucket readers throw without
 * keys, instead of answering "nothing built".
 */
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { describe, expect, it, vi } from 'vitest';

const READERS = /^(src|shared|local-api|mcp|workers\/atlas-live-read\/src|workers\/atlas-mcp\/src)\/.+\.(ts|tsx)$/;
const NOT_READERS = /(__tests__|\.test\.|\.d\.ts$)/;

/** Mac paths and the local API: never in a reader. */
const MAC_PATH = /['"`/]tmp\/|_live-data|localhost:5001|['"`]\/api\/live-/;
const MAC_PATH_ALLOWED: Record<string, string> = {
  'src/lib/liveCloudFetch.ts': 'dev builds only: an agency the cloud reader refuses (Studio\'s private demo) is asked of the local API',
  'shared/liveStudioAgencies.ts': 'Studio\'s agency menu, a dev-only page; its endpoint reads the cloud (liveFiles)',
  'local-api/live-dashboard.ts': 'a developer hint naming the analysis command, not a read',
  'mcp/diskStore.ts': 'used only behind ATLAS_MCP_DATA_DIR (an opt-in test folder) and by the cloud rebuild\'s split builder',
  'mcp/releaseMcpFiles.ts': 'runs in the cloud rebuild (its work folder)',
  'mcp/serviceDatesFile.ts': 'runs in the cloud rebuild and the daily job (its work folder)',
  'mcp/macAgencies.ts': 'CIV-5875: split files built on the Mac from the current release\'s own route files (tmp/mac-mcp), only for agencies the hosted split lacks',
  'mcp/weeklyReview.ts': 'a developer report, not a reader',
};

/** Filesystem imports: only these, each reading an opt-in folder, a key file or the committed registry. */
const FS_IMPORT = /from ['"](node:)?fs(\/promises)?['"]/;
const FS_ALLOWED: Record<string, string> = {
  'local-api/liveFiles.ts': 'LIVE_SEGMENTS_DIR, an opt-in test folder',
  'local-api/studioFiles.ts': 'STUDIO_DIR, an opt-in test folder',
  'local-api/mcp-coverage.ts': 'the read-only key file (CIV-5732), and the main checkout\'s .env.local for the Live feed keys',
  'local-api/analytics.ts': 'the read-only Analytics credentials file',
  'local-api/mcp-testers.ts': 'the MCP admin credentials file',
  'local-api/build-stats.ts': 'the AI chats\' own logs and its saved totals on this Mac (CIV-5812: Build stats, not a Live or MCP reader)',
  'local-api/agencyName.ts': 'the committed agency registry (config/agencies)',
  'local-api/live-studio-agencies.ts': 'the committed agency registry (config/agencies)',
  'local-api/researchIndex.ts': 'the Atlas-Internal and Atlas-Editorial study indexes (CIV-5123), not Live or MCP data',
  'local-api/mcpTestTallyLive.ts': 'the saved MCP test rounds and the test log (CIV-5229), no Live or MCP data',
  'mcp/liveNowData.ts': 'ATLAS_MCP_NOW_DIR, an opt-in test folder, and the read-only credentials file',
  'mcp/folderReader.ts': 'ATLAS_MCP_STORE=split:<folder> and ATLAS_MCP_LIVE_DIR, opt-in test folders',
  'mcp/diskStore.ts': 'ATLAS_MCP_DATA_DIR, an opt-in test folder',
  'mcp/packFolder.ts': 'CIV-6370: the release build\'s own split folder, packed before upload (and the gate\'s), not a reader',
  'mcp/macAgencies.ts': 'CIV-5875: split files built on the Mac from the current release\'s own route files (tmp/mac-mcp), only for agencies the hosted split lacks',
  'mcp/macReadCopy.ts': 'CIV-7818: scripts only, a copy of what they read from the live build of the release; the server and Studio\'s pages read straight from the cloud (checked below)',
  'mcp/releaseLivePrivate.ts': 'runs in the cloud job (studio-live-refresh / mcp-live)',
  'mcp/releaseMcpFiles.ts': 'runs in the cloud rebuild',
  'mcp/serviceDatesFile.ts': 'runs in the cloud rebuild and the daily job',
  'mcp/releaseServiceDates.ts': 'runs in the cloud rebuild and the daily job',
  'mcp/splitRelease.ts': 'runs in the cloud rebuild',
  'mcp/weeklyReview.ts': 'a developer report, not a reader',
  // CIV-4221 / CIV-4222: Mac tooling around the MCP, never a reader of Live or MCP data.
  'mcp/testTally.ts': 'counts the saved test rounds in the main checkout\'s _reports (a developer report, not a reader)',
  'mcp/roundFiles.ts': 'CIV-8183: reads the saved test rounds in the main checkout\'s _reports (a developer report, not a reader)',
  'mcp/mark-tools.ts': 'CIV-8183: writes the marks file beside a saved test round (a developer script)',
  'mcp/score-tools.ts': 'CIV-8183: lists the saved test rounds to add up their marks (a developer script)',
  'mcp/build-test-tally.ts': 'writes the committed test tally from the saved test rounds (a developer script)',
  'mcp/score-round.ts': 'records a test round\'s pass/fail beside its saved chat (a developer script)',
  'mcp/questionBank.ts': 'reads the committed question bank, QUESTIONS.md (a developer script, CIV-3199)',
  'mcp/draw-round.ts': 'writes a test round\'s questions and IDs for the runners (a developer script, CIV-3199)',
  'mcp/call-local.ts': 'runs a test round\'s saved calls file against the local MCP server and writes the answers beside it (a developer script, reads no Live or MCP data)',
  'mcp/gate/gate.ts': 'the MCP answer gate reads its committed frozen snapshot and pins and builds them in its own tmp folder (a check run in CI and the daily deploy, CIV-3199); no reader imports it',
  'mcp/gate/gateFiles.ts': 'readPins reads the gate\'s committed pin files (one per answer, CIV-5200), for gate.ts and the tests only; no reader imports it (checked below)',
  'mcp/localCallLog.ts': 'appends the local MCP server\'s own call log on this Mac (_reports/mcp-calls) and totals it for the MCP page; writes what was asked, reads no Live or MCP data',
  'src/test/noRealStorage.ts': 'tests only: the list of addresses a test was refused (CIV-7888)',
  'src/test/refusedAtEnd.ts': 'tests only: the same list, read when a run ends (CIV-7888)',
  'src/test/runTempFolder.ts': 'tests only: the temp folder each run gets and deletes (CIV-8045)',
  'shared/onDemand/onDemandServiceAreasShared.ts': 'the on-demand registry\'s pipeline export, never imported by the app',
  'shared/onDemand/onDemandExport.ts': 'the on-demand registry\'s pipeline export, never imported by the app',
  'shared/onDemand/onDemandSources.ts': 'the on-demand registry\'s pipeline export, never imported by the app',
};

const files = execFileSync('git', ['ls-files'], { encoding: 'utf8' }).split('\n').filter(f => READERS.test(f) && !NOT_READERS.test(f));

describe('Live and MCP readers read the cloud, never this Mac (CIV-2914)', () => {
  it('no reader names a Mac path or the local Live API', () => {
    const found = files.filter(f => !(f in MAC_PATH_ALLOWED) && MAC_PATH.test(readFileSync(f, 'utf8')));
    expect(found).toEqual([]);
  });

  it('the MCP server and Studio read straight from the cloud, never the copy scripts keep (Ryan, 2026-11-21, CIV-2014)', () => {
    const calls = files.filter(f => /^(mcp|local-api|shared)\//.test(f) && f !== 'mcp/currentRelease.ts').flatMap(f => readFileSync(f, 'utf8').match(/useCurrentRelease\([^)]*\)/g) ?? []);
    expect(calls.length).toBeGreaterThan(1);
    expect(calls.filter(c => !c.includes('straight: true'))).toEqual([]);
    expect(files.filter(f => f !== 'mcp/currentRelease.ts' && /macReadCopy['"]/.test(readFileSync(f, 'utf8')))).toEqual([]);
  });

  it('no reader imports the filesystem, except the listed opt-in folders and key files', () => {
    const found = files.filter(f => !(f in FS_ALLOWED) && FS_IMPORT.test(readFileSync(f, 'utf8')));
    expect(found).toEqual([]);
  });

  it('no reader imports the MCP answer gate, which reads its snapshot from disk (CIV-3199)', () => {
    const found = files.filter(f => !f.startsWith('mcp/gate/') && /from ['"][^'"]*\/gate\/(gate|gateFiles)(\.js|\.ts)?['"]/.test(readFileSync(f, 'utf8')));
    expect(found).toEqual([]);
  });

  it('the exceptions still exist, so the list cannot go stale', () => {
    expect([...Object.keys(MAC_PATH_ALLOWED), ...Object.keys(FS_ALLOWED)].filter(f => !files.includes(f))).toEqual([]);
  });

  it('liveFiles() and studioFiles() throw without the read-only keys, rather than answer "nothing built"', async () => {
    vi.resetModules();
    vi.doMock('../../local-api/mcp-coverage.js', () => ({ mainCheckoutEnv: () => ({}), mainCheckoutRoot: () => null }));
    const saved = { live: process.env.LIVE_SEGMENTS_DIR, studio: process.env.STUDIO_DIR };
    delete process.env.LIVE_SEGMENTS_DIR;
    delete process.env.STUDIO_DIR;
    try {
      const { liveFiles } = await import('../../local-api/liveFiles');
      const { studioFiles } = await import('../../local-api/studioFiles');
      expect(() => liveFiles()).toThrow(/read-only keys/);
      expect(() => studioFiles()).toThrow(/read-only keys/);
    } finally {
      if (saved.live !== undefined) process.env.LIVE_SEGMENTS_DIR = saved.live;
      if (saved.studio !== undefined) process.env.STUDIO_DIR = saved.studio;
      vi.doUnmock('../../local-api/mcp-coverage.js');
      vi.resetModules();
    }
  });
});
