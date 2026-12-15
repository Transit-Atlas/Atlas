-- CIV-5974 (Ryan, 2026-12-15: "internal questions shouldnt count right here"): a call our own checks made, marked when it is
-- made from the request's MCP_CHECK_HEADER (shared/mcpLinks.ts), never guessed from the question. Such calls stay in the
-- table but out of every link's counts, call log and MCP Analytics. Every existing call starts as not a check.
ALTER TABLE calls ADD COLUMN internal_check INTEGER NOT NULL DEFAULT 0;
