-- CIV-4992 (Ryan, 2026-12-10, picked 1): a link can expire. When it stops working (ISO time), set when the link is made
-- (shared/mcpLinks.ts MCP_LINK_EXPIRY_DAYS_DEFAULT: 30 days for External and Agency, none for Internal). Every existing link
-- keeps NULL, so none of them expires.
ALTER TABLE testers ADD COLUMN expires_at TEXT;
