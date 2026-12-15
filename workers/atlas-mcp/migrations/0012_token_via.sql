-- CIV-5856: how a call's link token arrived: 'path' (/t/<token>/mcp), 'header' (Authorization or X-Api-Key) or 'query'
-- (?key=). Never the token. Read once on 2026-12-30 (scripts/ops/mcp-token-via.ts) to decide whether ?key= can go; NULL on
-- calls logged before this column.
ALTER TABLE calls ADD COLUMN token_via TEXT;
