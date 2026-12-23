/**
 * The Studio MCP's tools run in this process over a folder of split release files, with the Live recordings never read
 * (the gate and the card-compare check). The caller sets ATLAS_MCP_* first: the modules read them as they load.
 */
export async function inProcessTools(split: string) {
  for (const key of ['R2_LIVE_READ_ACCESS_KEY_ID', 'R2_LIVE_READ_SECRET_ACCESS_KEY', 'MCP_LIVE_BUCKET', 'ATLAS_MCP_R2_READ_ACCOUNT_ID', 'ATLAS_MCP_R2_READ_KEY_ID', 'ATLAS_MCP_R2_READ_SECRET']) delete process.env[key];
  const data = await import('./atlasData');
  const { splitStore } = await import('../shared/mcpSplitStore');
  const { folderReader } = await import('./folderReader');
  const { splitLiveReader, useLiveReader } = await import('./liveData');
  const { serverHandlers } = await import('./serverTools');
  const { runTool } = await import('./rpc');
  data.useStore(splitStore(folderReader(split)));
  useLiveReader(splitLiveReader(async () => null));
  return { data, runTool, handlers: serverHandlers as Record<string, (args: Record<string, unknown>) => unknown> };
}
