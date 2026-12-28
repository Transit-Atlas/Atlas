// CIV-7610: the agency files a rebuild still holds on this machine (pipeline/heldRunFiles.ts), one path a line, for tar -T. Nothing when it holds none.
import { existsSync, readFileSync } from 'node:fs';
const dir = 'tmp/derived-reprocess', list = `${dir}/held-run.json`;
if (existsSync(list)) {
  const { slugs, suffixes } = JSON.parse(readFileSync(list, 'utf8'));
  console.log([list, ...slugs.flatMap(slug => suffixes.map(suffix => `${dir}/${slug}/${slug}${suffix}.json`))].join('\n'));
}
