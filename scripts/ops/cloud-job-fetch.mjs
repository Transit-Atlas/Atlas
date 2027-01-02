// CIV-6880: loaded before a cloud job's scripts (node --import), so a read of the public data address goes to the copy that
// cloud-job-data.ts serves on the runner. Scripts keep the address they use on the Mac.
// ATLAS_CLOUD_DATA is that copy's address (worker-check-tag.yml), ATLAS_PUBLIC_DATA the public one (cloud-job.sh).
// CIV-8120: a dropped connection is tried again, and a read that still fails is noted in ATLAS_LOST_READS, whatever the script does with the error:
// cloud-job.sh fails the job for it. A count once lost YRT to one and ended green with 80 of 81 agencies.
import { appendFileSync } from 'node:fs';
const PUBLIC = `${process.env.ATLAS_PUBLIC_DATA}/`, copy = process.env.ATLAS_CLOUD_DATA;
if (copy && process.env.ATLAS_PUBLIC_DATA) {
  const real = globalThis.fetch, lost = new Set(), note = (what, key) => { if (process.env.ATLAS_LOST_READS) appendFileSync(process.env.ATLAS_LOST_READS, `${what} ${key}\n`); };
  async function kept(ask, key, method = 'GET') {
    for (const wait of [200, 1000, 3000, null]) {
      try {
        const answer = await ask();
        if (lost.delete(key)) note('got', key);
        return answer;
      } catch (error) {
        if (error?.name === 'AbortError') throw error; // the script's own choice
        if (wait === null || error?.name === 'TimeoutError' || !/^(GET|HEAD)$/i.test(method)) { lost.add(key); note('lost', key); throw error; }
        await new Promise(go => setTimeout(go, wait));
      }
    }
  }
  globalThis.fetch = (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(PUBLIC)) return real(input, init);
    const at = `${copy}/${url.slice(PUBLIC.length)}`;
    return kept(() => real(input instanceof Request ? new Request(at, input) : at, init), at.slice(copy.length + 1).split('?')[0], init?.method ?? input.method);
  };
}
