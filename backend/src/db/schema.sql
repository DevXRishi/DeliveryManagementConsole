CREATE TABLE IF NOT EXISTS users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(20) NOT NULL CHECK (role IN ('admin', 'rider')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS stores (
  id SERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL CHECK (latitude BETWEEN -90 AND 90),
  longitude DOUBLE PRECISION NOT NULL CHECK (longitude BETWEEN -180 AND 180),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS riders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL UNIQUE REFERENCES users(id) ON DELETE RESTRICT,
  current_latitude DOUBLE PRECISION NOT NULL CHECK (current_latitude BETWEEN -90 AND 90),
  current_longitude DOUBLE PRECISION NOT NULL CHECK (current_longitude BETWEEN -180 AND 180),
  is_online BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS orders (
  id SERIAL PRIMARY KEY,
  store_id INTEGER NOT NULL REFERENCES stores(id) ON DELETE RESTRICT,
  rider_id INTEGER REFERENCES riders(id) ON DELETE RESTRICT,
  customer_name VARCHAR(100) NOT NULL DEFAULT 'Customer',
  customer_latitude DOUBLE PRECISION NOT NULL CHECK (customer_latitude BETWEEN -90 AND 90),
  customer_longitude DOUBLE PRECISION NOT NULL CHECK (customer_longitude BETWEEN -180 AND 180),
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  status VARCHAR(30) NOT NULL DEFAULT 'placed'
    CHECK (status IN ('placed', 'accepted', 'rider_assigned', 'picked_up', 'delivered', 'cancelled')),
  cancel_reason VARCHAR(100),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  accepted_at TIMESTAMPTZ,
  assigned_at TIMESTAMPTZ,
  picked_up_at TIMESTAMPTZ,
  delivered_at TIMESTAMPTZ,
  cancelled_at TIMESTAMPTZ,
  CONSTRAINT chk_orders_rider_assignment_consistency CHECK (
    (status IN ('placed', 'accepted', 'cancelled') AND rider_id IS NULL)
    OR (status IN ('rider_assigned', 'picked_up', 'delivered') AND rider_id IS NOT NULL)
  )
);

CREATE TABLE IF NOT EXISTS order_status_history (
  id SERIAL PRIMARY KEY,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  from_status VARCHAR(30),
  to_status VARCHAR(30) NOT NULL
    CHECK (to_status IN ('placed', 'accepted', 'rider_assigned', 'picked_up', 'delivered', 'cancelled')),
  changed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
  note TEXT,
  changed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_orders_status_created_at
  ON orders (status, created_at);

CREATE INDEX IF NOT EXISTS idx_orders_accepted_queue
  ON orders (accepted_at, id)
  WHERE status = 'accepted';

CREATE INDEX IF NOT EXISTS idx_orders_rider_active
  ON orders (rider_id, assigned_at, id)
  WHERE status IN ('rider_assigned', 'picked_up');

CREATE INDEX IF NOT EXISTS idx_order_history_order_id
  ON order_status_history (order_id, changed_at);

CREATE OR REPLACE FUNCTION enforce_rider_active_order_limit()
RETURNS TRIGGER AS $$
DECLARE
  active_count INTEGER;
BEGIN
  IF NEW.rider_id IS NOT NULL AND NEW.status IN ('rider_assigned', 'picked_up') THEN
    -- Lock the rider row so concurrent assignments serialize on the same rider
    PERFORM 1 FROM riders WHERE id = NEW.rider_id FOR UPDATE;

    SELECT COUNT(*)
    INTO active_count
    FROM orders
    WHERE rider_id = NEW.rider_id
      AND status IN ('rider_assigned', 'picked_up')
      AND id IS DISTINCT FROM NEW.id;

    IF active_count >= 2 THEN
      RAISE EXCEPTION 'Rider % already has the maximum of 2 active orders', NEW.rider_id
        USING ERRCODE = 'check_violation';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trg_orders_rider_limit
  BEFORE INSERT OR UPDATE OF rider_id, status ON orders
  FOR EACH ROW
  EXECUTE FUNCTION enforce_rider_active_order_limit();
