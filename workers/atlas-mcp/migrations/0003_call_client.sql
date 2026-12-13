-- CIV-4222: the app that made each call (MCP initialize clientInfo name and version) and the server version that answered.
-- Missing on calls logged before it.
ALTER TABLE calls ADD COLUMN client_name TEXT;
ALTER TABLE calls ADD COLUMN client_version TEXT;
ALTER TABLE calls ADD COLUMN server_version TEXT;
-- CIV-4222: each link's own settings, set on the MCP page; no link is named in code or config (Ryan, 2026-12-05: "I don't
-- think any links should be hardcoded right"). internal (his "1": a tickbox stored with each link): our own link, whose calls
-- are never deleted and which the weekly review leaves out. daily_cap: its calls a day; empty uses DAILY_CALL_CAP.
ALTER TABLE testers ADD COLUMN internal INTEGER NOT NULL DEFAULT 0;
ALTER TABLE testers ADD COLUMN daily_cap INTEGER;
