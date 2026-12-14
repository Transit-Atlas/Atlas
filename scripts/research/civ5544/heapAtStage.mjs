// CIV-5544 study only: preloaded with `node --import`, it samples allocations from the start (inspector HeapProfiler
// sampling) and, when the pipeline prints "Deriving per-stop metadata" (the stage where TTC's heap peaks), writes the
// live sampled allocations by stack to $HEAP_PROFILE_OUT. Works on any commit: it reads only the status text.
import inspector from 'node:inspector';
import { writeFileSync } from 'node:fs';

const out = process.env.HEAP_PROFILE_OUT;
const session = new inspector.Session();
session.connect();
const post = (method, params = {}) => new Promise((resolve, reject) => session.post(method, params, (err, res) => (err ? reject(err) : resolve(res))));
await post('HeapProfiler.enable');
await post('HeapProfiler.startSampling', { samplingInterval: 32768 });

let done = false;
const marker = 'Deriving per-stop metadata';
for (const stream of [process.stdout, process.stderr]) {
  const write = stream.write.bind(stream);
  stream.write = (chunk, ...rest) => {
    if (!done && out && String(chunk).includes(marker)) {
      done = true;
      post('HeapProfiler.collectGarbage')
        .then(() => post('HeapProfiler.getSamplingProfile'))
        .then(({ profile }) => { writeFileSync(out, JSON.stringify(profile)); write(`[civ5544] heap profile written: ${out}\n`); })
        .catch(e => write(`[civ5544] heap profile failed: ${e?.message ?? e}\n`));
    }
    return write(chunk, ...rest);
  };
}
