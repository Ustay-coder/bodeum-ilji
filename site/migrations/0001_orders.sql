CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  plan TEXT NOT NULL,
  amount INTEGER NOT NULL,
  name TEXT NOT NULL,
  email TEXT NOT NULL,
  school TEXT NOT NULL,
  depositor TEXT NOT NULL,
  document TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('waiting', 'paid', 'cancelled')),
  created_at INTEGER NOT NULL,
  paid_at INTEGER
);
CREATE INDEX orders_created_at ON orders (created_at DESC);
