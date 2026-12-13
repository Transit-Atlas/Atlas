-- CIV-5323: a link used by a script (a test round, a scheduled check) rather than a person, so the MCP page can mark it
-- "automated" and keep its calls apart. Set from the page's toggle (POST /admin/testers/<name>/settings), never by name in
-- code. Every existing link starts as not automated.
ALTER TABLE testers ADD COLUMN automated INTEGER NOT NULL DEFAULT 0;
