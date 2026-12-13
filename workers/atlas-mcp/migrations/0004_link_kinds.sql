-- CIV-4237 (CIV-4228's plan, approved by Ryan): each link has a kind, Internal, Agency or Tester (shared/mcpLinks.ts),
-- replacing CIV-4222's internal tickbox, which the code no longer reads. Links ticked Internal become Internal; every other
-- link starts as a Tester. Nothing is deleted.
ALTER TABLE testers ADD COLUMN kind TEXT NOT NULL DEFAULT 'tester';
UPDATE testers SET kind = 'internal' WHERE internal = 1;
-- An Internal link's full link (Ryan: "for internal ones at least we should store the actual url maybe too"), shown with
-- a Copy button on the MCP page behind the admin key. Agency and Tester links keep only the hash.
ALTER TABLE testers ADD COLUMN full_link TEXT;

-- A link's rows: one city each and the data kinds it opens there (a JSON list). Stored and shown; read for access by CIV-4238.
CREATE TABLE link_rows (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  tester TEXT NOT NULL,
  city TEXT NOT NULL,
  kinds TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX link_rows_tester ON link_rows (tester);
