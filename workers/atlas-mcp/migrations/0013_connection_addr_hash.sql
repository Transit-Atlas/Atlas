-- A refused row carries a short hash of the caller's address (addressLimit.ts), never the raw address, so at most one
-- refused row an hour is written per address. Null on every row logged before this column, and on initialize rows.
ALTER TABLE connections ADD COLUMN addr_hash TEXT;
CREATE INDEX connections_addr_hash_at ON connections (addr_hash, at);
