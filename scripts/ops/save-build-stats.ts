/**
 * CIV-6006: the Build stats page's scheduled job on this Mac. Nobody starts it: macOS (launchd) runs it every BUILD_STATS_EVERY_HOURS, at
 * login, and once on waking if a run was missed. CIV-6105: at set clock times (BUILD_STATS_RUN_HOURS), not a 24-hour interval: the interval
 * counts only time awake, so a Mac that sleeps most nights ran it 2 days late (Dec 18 to Dec 20). The chat logs it counts exist only here, so it can't be a cloud job. Counts only.
 *   npx tsx scripts/ops/save-build-stats.ts              counts the logs and saves ~/.atlas/build-stats.json
 *   npx tsx scripts/ops/save-build-stats.ts --install    sets up the job (run once, from the main checkout)
 *   npx tsx scripts/ops/save-build-stats.ts --uninstall  removes it
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { saveBuildStats } from '../../local-api/build-stats';
import { BUILD_STATS_EVERY_HOURS } from '../../shared/buildStats';

export const JOB_LABEL = 'fyi.transitatlas.build-stats';

/** The clock hours the job runs at, every BUILD_STATS_EVERY_HOURS from 3 AM; a slot missed asleep runs once on waking. */
export const BUILD_STATS_RUN_HOURS: readonly number[] = Array.from({ length: Math.max(1, Math.floor(24 / BUILD_STATS_EVERY_HOURS)) }, (_, i) => (3 + i * BUILD_STATS_EVERY_HOURS) % 24);

/** The job's launchd file: this checkout's own script, at the lowest priority, with Homebrew's node on its path. */
export function jobPlist(repo: string, home: string): string {
  const text = (s: string) => `<string>${s.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</string>`;
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key>${text(JOB_LABEL)}
  <key>ProgramArguments</key><array>${[join(repo, 'node_modules/.bin/tsx'), join(repo, 'scripts/ops/save-build-stats.ts')].map(text).join('')}</array>
  <key>WorkingDirectory</key>${text(repo)}
  <key>EnvironmentVariables</key><dict><key>PATH</key>${text('/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin')}</dict>
  <key>RunAtLoad</key><true/>
  <key>StartCalendarInterval</key><array>${BUILD_STATS_RUN_HOURS.map(h => `<dict><key>Hour</key><integer>${h}</integer><key>Minute</key><integer>0</integer></dict>`).join('')}</array>
  <key>ProcessType</key><string>Background</string>
  <key>Nice</key><integer>15</integer>
  <key>LowPriorityIO</key><true/>
  <key>StandardOutPath</key>${text(join(home, '.atlas/build-stats.log'))}
  <key>StandardErrorPath</key>${text(join(home, '.atlas/build-stats.log'))}
</dict></plist>
`;
}

async function main() {
  const home = homedir();
  const repo = dirname(dirname(dirname(fileURLToPath(import.meta.url))));
  const file = join(home, 'Library/LaunchAgents', `${JOB_LABEL}.plist`);
  const domain = `gui/${process.getuid!()}`;
  const stop = () => { try { execFileSync('launchctl', ['bootout', `${domain}/${JOB_LABEL}`], { stdio: 'ignore' }); } catch { /* not loaded */ } };
  if (process.argv.includes('--uninstall')) { stop(); rmSync(file, { force: true }); console.log('Build stats job removed.'); return; }
  if (process.argv.includes('--install')) {
    // A worktree comes and goes; the job must keep running, so it only ever points at the main checkout (its .git is a folder).
    if (!existsSync(join(repo, '.git')) || !statSync(join(repo, '.git')).isDirectory()) throw new Error('Install the job from the main checkout, not a worktree.');
    mkdirSync(dirname(file), { recursive: true });
    mkdirSync(join(home, '.atlas'), { recursive: true });
    stop();
    writeFileSync(file, jobPlist(repo, home));
    execFileSync('launchctl', ['bootstrap', domain, file]);
    console.log(`Build stats job installed: every ${BUILD_STATS_EVERY_HOURS} hours, from ${repo}.`);
    return;
  }
  const stats = await saveBuildStats();
  console.log(`${stats.readAt} saved ${stats.days.length} token rows, ${stats.work?.length ?? 0} work days`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) await main();
