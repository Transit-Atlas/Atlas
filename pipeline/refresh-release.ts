#!/usr/bin/env npx tsx
/**
 * CIV-7610: a release can't be made from a laptop. The publish refuses one without the Atlas Studio MCP files, which only the release
 * workflows build, so this used to send the refreshed agencies and the whole release, use up the day's one release, and then be refused.
 * It now stops before it sends anything and gives the command that does the same in the cloud.
 *
 *   npm run refresh-release -- sct translink --allow sct:drop
 */
const FLAGS: Record<string, string> = { '--allow': 'allow', '--wrong-service': 'wrong_service' };
const slugs: string[] = [], inputs = new Map<string, string[]>(), left: string[] = [];
const args = process.argv.slice(2);
for (let i = 0; i < args.length; i++) {
  const [flag, value] = args[i].split('=');
  if (FLAGS[flag]) inputs.set(FLAGS[flag], [...(inputs.get(FLAGS[flag]) ?? []), value ?? args[++i] ?? '']);
  else if (flag === '--force') inputs.set('force', ['true']);
  else if (flag.startsWith('--')) left.push(flag);
  else slugs.push(flag);
}
const command = ['gh workflow run refresh-feeds.yml -f mode=write', `-f agencies="${slugs.join(' ') || '<agency-slug>'}"`, ...[...inputs].map(([name, values]) => `-f ${name}="${values.join(' ')}"`)].join(' ');
console.error(`Nothing was sent: a release is made in the cloud, not here. Run this instead (it goes live, so it needs a go-ahead):\n  ${command}`);
if (left.length) console.error(`The workflow has no option for ${left.join(', ')}.`);
process.exit(1);
