-- معاملات خيبر — Cloudflare D1 schema (TEST MODE ONLY)
CREATE TABLE IF NOT EXISTS orders (
  id TEXT PRIMARY KEY,
  tracking_hash TEXT NOT NULL,
  sku TEXT NOT NULL,
  product TEXT NOT NULL,
  buyer TEXT NOT NULL,
  player_id TEXT NOT NULL,
  display_amount INTEGER NOT NULL DEFAULT 0,
  currency TEXT NOT NULL DEFAULT 'IRR',
  payment_status TEXT NOT NULL DEFAULT 'TEST_ONLY',
  fulfillment_status TEXT NOT NULL DEFAULT 'NOT_STARTED',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_orders_created_at ON orders(created_at);
CREATE INDEX IF NOT EXISTS idx_orders_payment_status ON orders(payment_status);
