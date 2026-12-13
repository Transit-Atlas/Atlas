-- CIV-5453 (Ryan, 2026-12-13, picked 1 on CIV-5365): a count of blocked MCP lookups per link per minute, one row for each
-- minute with any blocked call (the 30-a-minute limit or the daily cap). Only the link, the minute and the count: no
-- question, arguments or answer.
CREATE TABLE blocked_calls (
  tester TEXT NOT NULL,              -- the link's name, as calls.tester
  minute TEXT NOT NULL,              -- UTC, "YYYY-MM-DDTHH:MM"
  count INTEGER NOT NULL,
  PRIMARY KEY (tester, minute)
);
