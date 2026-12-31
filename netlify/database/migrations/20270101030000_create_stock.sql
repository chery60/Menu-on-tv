-- What happened to each ingredient, and what is left of it (MT-116, ADR-016). Ingredients and recipes are in the
-- `stock` document. Amounts are whole grams, millilitres or pieces. Movements are only ever added to: a wrong number is
-- put right with a count.
CREATE TABLE stock_movements (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  -- made: a dish took it, or gave it back. The rest are what people entered.
  kind TEXT NOT NULL CHECK (kind IN ('made', 'bought', 'wasted', 'counted')),
  -- What it added, below zero for what it took. For a count, what was left.
  amount BIGINT NOT NULL,
  -- When the dish was made, or when it was entered, and the ordering day of that.
  at TIMESTAMPTZ NOT NULL,
  business_day DATE NOT NULL,
  -- The ingredient was counted after the dish was made, so the level stayed as it was.
  settled BOOLEAN NOT NULL,
  -- For made: the order's line, and how many portions, below zero when they were put back.
  order_id TEXT,
  line_id TEXT,
  portions INTEGER,
  -- For the rest: made by the page for one save, so sending it twice records it once; and who saved it.
  key TEXT,
  user_id TEXT,
  user_role TEXT CHECK (user_role IN ('owner', 'staff')),
  UNIQUE (restaurant_id, key, ingredient_id),
  CHECK (CASE WHEN kind = 'made'
    THEN order_id IS NOT NULL AND line_id IS NOT NULL AND portions IS NOT NULL AND portions <> 0 AND sign(amount) = -sign(portions)
    ELSE key IS NOT NULL AND user_id IS NOT NULL AND user_role IS NOT NULL AND NOT settled
      AND CASE kind WHEN 'bought' THEN amount > 0 WHEN 'wasted' THEN amount < 0 ELSE amount >= 0 END
  END)
);

CREATE INDEX stock_movements_ingredient ON stock_movements (restaurant_id, ingredient_id, business_day);
CREATE INDEX stock_movements_order ON stock_movements (order_id) WHERE order_id IS NOT NULL;

-- What is left, changed in the same transaction as the movement. An ingredient has a row once it has moved.
CREATE TABLE stock_levels (
  restaurant_id TEXT NOT NULL,
  ingredient_id TEXT NOT NULL,
  -- Null until the first count. Below zero when more was used than we know about.
  level BIGINT,
  counted BIGINT CHECK (counted >= 0),
  counted_at TIMESTAMPTZ,
  PRIMARY KEY (restaurant_id, ingredient_id),
  CHECK ((level IS NULL) = (counted IS NULL) AND (counted IS NULL) = (counted_at IS NULL))
);

CREATE TRIGGER stock_movements_kept BEFORE UPDATE OR DELETE ON stock_movements FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER stock_movements_not_emptied BEFORE TRUNCATE ON stock_movements FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
