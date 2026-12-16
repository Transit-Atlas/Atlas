import { describe, expect, it } from 'vitest';
import { memoryStore } from '../shared/mcpMemoryStore';

// #2049 (CIV-3624): "Port Authority" answered for PATH (Port Authority Trans-Hudson), never for Pittsburgh Regional
// Transit, which went by "Port Authority" (of Allegheny County) until 2022.
const PATH = { slug: 'path', name: 'PATH (Port Authority Trans-Hudson)', region: 'New Jersey', cities: [], lastFeedExpiry: '20271231', center: [40.73, -74.03] as [number, number] };
const PRT = { slug: 'port-authority-pa', name: 'Pittsburgh Regional Transit', region: 'Pennsylvania', cities: [], lastFeedExpiry: '20271231', center: [40.44, -79.99] as [number, number] };
const meta = {
  path: { shortName: 'PATH', parentAgency: null },
  'port-authority-pa': { shortName: 'PRT', parentAgency: null, formerNames: ['Port Authority', 'Port Authority of Allegheny County'] },
};

async function load() {
  const data = await import('./atlasData');
  data.useStore(memoryStore({ catalog: [PATH, PRT], meta, files: {} }));
  return data;
}

describe('an agency found by a name it went by before (#2049)', () => {
  it('asks which agency "Port Authority" means, never settling on PATH', async () => {
    const data = await load();
    await expect(data.findAgency('Port Authority', [PATH, PRT])).rejects.toThrow(/matches several agencies: .*PATH \(Port Authority Trans-Hudson\).*Pittsburgh Regional Transit|matches several agencies: .*Pittsburgh Regional Transit.*PATH/);
  });

  it('finds Pittsburgh Regional Transit by its full former name', async () => {
    const data = await load();
    expect((await data.findAgency('Port Authority of Allegheny County', [PATH, PRT]))?.slug).toBe('port-authority-pa');
  });

  it('leaves other names as they were', async () => {
    const data = await load();
    expect((await data.findAgency('PATH', [PATH, PRT]))?.slug).toBe('path');
    expect((await data.findAgency('Trans-Hudson', [PATH, PRT]))?.slug).toBe('path');
    expect((await data.findAgency('Pittsburgh', [PATH, PRT]))?.slug).toBe('port-authority-pa');
  });

  it('gives each agency\'s former names among its other names', async () => {
    const data = await load();
    expect((await data.otherNames()).get('port-authority-pa')).toEqual(['PRT', 'Port Authority', 'Port Authority of Allegheny County']);
    expect((await data.otherNames()).get('path')).toEqual(['PATH']);
  });
});
