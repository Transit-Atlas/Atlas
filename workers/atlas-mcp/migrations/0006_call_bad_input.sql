-- CIV-5198 (Atlas-Internal#1523): 1 where a call's error answered its input (no agency, route or stop of that name, a part
-- of the day the tool doesn't know), so the MCP page's error rates count failures only. 0 on calls logged before it.
ALTER TABLE calls ADD COLUMN bad_input INTEGER NOT NULL DEFAULT 0;
