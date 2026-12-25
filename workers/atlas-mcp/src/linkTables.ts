/**
 * CIV-7393: every table holding rows under a link's name (its `tester` column), so a link is deleted or renamed whole. The privacy page offers to
 * delete a link "together with its log"; connections and blocked_calls were missed. linkTables.test.ts holds the list to the migrations.
 */
/** What a link's log is: its calls, its connections and its turned-away calls. */
export const LINK_LOG_TABLES = ['calls', 'connections', 'blocked_calls'] as const;
export const LINK_TABLES = [...LINK_LOG_TABLES, 'link_rows'] as const;

const changes = (r: { meta: { changes?: number } } | undefined) => r?.meta.changes ?? 0;

/** Deletes a link's log, in one transaction; returns how many calls went. */
export async function deleteLinkLog(db: D1Database, name: string): Promise<number> {
  return changes((await db.batch(LINK_LOG_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE tester = ?`).bind(name))))[0]);
}

/** Deletes a link with every row under its name, in one transaction. */
export async function deleteLink(db: D1Database, name: string): Promise<{ calls: number; deleted: boolean }> {
  const done = await db.batch([...LINK_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE tester = ?`).bind(name)), db.prepare('DELETE FROM testers WHERE name = ?').bind(name)]);
  return { calls: changes(done[0]), deleted: changes(done.at(-1)) > 0 };
}

/** Moves a link and every row under its name to a name no link has, in one transaction. Rows an earlier link of that name left behind go first, so they never pass to this one; a rename that finds no link touches nothing. */
export async function renameLink(db: D1Database, name: string, to: string): Promise<{ calls: number; renamed: boolean }> {
  if (!await db.prepare('SELECT 1 FROM testers WHERE name = ?').bind(name).first()) return { calls: 0, renamed: false };
  const done = await db.batch([
    db.prepare('UPDATE testers SET name = ? WHERE name = ?').bind(to, name),
    ...LINK_TABLES.map(t => db.prepare(`DELETE FROM ${t} WHERE tester = ?`).bind(to)),
    ...LINK_TABLES.map(t => db.prepare(`UPDATE ${t} SET tester = ? WHERE tester = ?`).bind(to, name)),
  ]);
  return { calls: changes(done[1 + LINK_TABLES.length]), renamed: changes(done[0]) > 0 };
}
