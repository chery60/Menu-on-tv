-- Orders from guests and kiosks (MT-107, ADR-010). The order itself is `body`; the columns are what we look it up by.
CREATE TABLE orders (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  -- SHA-256 of the guest's status link. Unique, so a double tap or a retry never makes a second order.
  secret_hash TEXT NOT NULL UNIQUE,
  business_day DATE NOT NULL,
  number INTEGER NOT NULL,
  placed_at TIMESTAMPTZ NOT NULL,
  -- Null while the order is open.
  ended_at TIMESTAMPTZ,
  -- When the clock next closes this order or clears its names and notes; null when it has nothing left to do.
  tick_at TIMESTAMPTZ,
  -- Where to send the ready alert, if the guest asked for one. Cleared when the order ends.
  push JSONB,
  body JSONB NOT NULL,
  UNIQUE (restaurant_id, business_day, number)
);

CREATE INDEX orders_open ON orders (restaurant_id) WHERE ended_at IS NULL;
CREATE INDEX orders_finished ON orders (restaurant_id, business_day, ended_at DESC) WHERE ended_at IS NOT NULL;
CREATE INDEX orders_tick ON orders (tick_at) WHERE tick_at IS NOT NULL;
CREATE INDEX orders_placed ON orders (placed_at);

-- When each kitchen display and kiosk was last on. Beside the orders because every open display writes to it all day.
CREATE TABLE device_checkins (
  device_id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  seen_at TIMESTAMPTZ NOT NULL
);

CREATE INDEX device_checkins_restaurant ON device_checkins (restaurant_id);
