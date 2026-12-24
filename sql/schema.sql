CREATE TABLE IF NOT EXISTS orders (
  id BIGSERIAL PRIMARY KEY,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  email TEXT,
  copies INTEGER NOT NULL DEFAULT 1 CHECK (copies BETWEEN 1 AND 100),
  paper_size TEXT NOT NULL CHECK (paper_size IN ('A4','A3')),
  print_type TEXT NOT NULL CHECK (print_type IN ('bw','color')),
  sides TEXT NOT NULL CHECK (sides IN ('single','double')),
  notes TEXT,
  file_path TEXT NOT NULL,
  original_filename TEXT NOT NULL,
  file_size BIGINT NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','accepted','printing','ready','completed','cancelled')),
  payment_status TEXT NOT NULL DEFAULT 'unpaid'
    CHECK (payment_status IN ('unpaid','paid')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS orders_created_at_idx ON orders (created_at DESC);
