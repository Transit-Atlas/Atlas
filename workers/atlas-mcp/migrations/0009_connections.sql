-- CIV-5464 (from CIV-5454's logging review): who connected and who was turned away. One row per MCP initialize (the app's
-- name and version, the protocol it asked for, a hash of the instructions the server sent) and per refused link (unknown
-- or expired). The link's name only, never its token or any key; an unknown link has no name. Cap and rate-limit blocks
-- are counted in blocked_calls (CIV-5453), not here.
CREATE TABLE connections (
  at TEXT NOT NULL,                  -- UTC ISO time
  tester TEXT,                       -- the link's name, as calls.tester; null for an unknown link
  event TEXT NOT NULL,               -- 'initialize' or 'refused'
  reason TEXT,                       -- a refusal's reason: 'unknown link' or 'expired link'
  client_name TEXT,                  -- MCP initialize clientInfo, where the request carried one
  client_version TEXT,
  protocol_version TEXT,
  instructions_hash TEXT,            -- the first 12 hex of the SHA-256 of the instructions sent (initialize only)
  server_version TEXT
);
CREATE INDEX connections_at ON connections (at);
