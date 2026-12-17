-- Replacements of pre-lot receipts retain their position in the pooled ledger.
ALTER TABLE stock_movements ADD COLUMN legacy_position BIGINT NULL;
