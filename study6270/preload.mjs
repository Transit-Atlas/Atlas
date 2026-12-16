// Study CIV-6270: moves this process's clock to STUDY_NOW, and blocks, replaces or records the agency's feed downloads.
import { existsSync, readFileSync, writeFileSync, appendFileSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
const RealDate = Date;
if (process.env.STUDY_NOW) {
  const offset = Number(process.env.STUDY_OFFSET);
  globalThis.Date = new Proxy(RealDate, {
    construct: (t, args, nt) => Reflect.construct(t, args.length ? args : [RealDate.now() + offset], nt),
    apply: () => new RealDate(RealDate.now() + offset).toString(),
    get: (t, k, r) => (k === 'now' ? () => RealDate.now() + offset : Reflect.get(t, k, r)),
  });
}
const mode = process.env.STUDY_DOWNLOAD ?? '';
const urls = new Set((process.env.STUDY_URLS ?? '').split(' ').filter(Boolean));
const realFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = String(input?.url ?? input);
  if (!mode || !urls.has(url)) return realFetch(input, init);
  if (mode === 'block') return new Response('blocked for the test', { status: 403 });
  if (mode.startsWith('file:')) return new Response(readFileSync(mode.slice(5)));
  const cached = `${process.env.STUDY_CACHE}/${createHash('sha256').update(url).digest('hex').slice(0, 12)}.zip`;
  if (existsSync(cached)) return new Response(readFileSync(cached));
  const res = await realFetch(input, init);
  if (!res.ok) return res;
  const body = Buffer.from(await res.arrayBuffer());
  writeFileSync(cached, body);
  return new Response(body);
};
// What the run would have uploaded (nothing is: ATLAS_NO_WRITE=1 and read-only keys).
let n = 0;
globalThis.__studyPut = (bucket, key, body) => {
  const out = process.env.STUDY_OUT;
  if (!out) return;
  mkdirSync(out, { recursive: true });
  const name = `${process.pid}-${n++}.bin`;
  const held = typeof body === 'string' || Buffer.isBuffer(body);
  if (held) writeFileSync(`${out}/${name}`, body);
  appendFileSync(`${out}/manifest.tsv`, `${bucket === process.env.R2_ARCHIVE_BUCKET_NAME ? 'private' : 'public'}\t${key}\t${held ? name : '-'}\n`);
};
