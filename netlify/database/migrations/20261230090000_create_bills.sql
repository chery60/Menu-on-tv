-- Bills and the money taken and given back for them (MT-103, MT-113, ADR-012). Nothing may change or remove a row once it
-- is written: a mistake is put right with a refund, which is a row of its own. They outlive the orders they were made from.
CREATE TABLE bills (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  -- 1, 2, 3 and on for each restaurant, given when the money is taken.
  number INTEGER NOT NULL CHECK (number > 0),
  business_day DATE NOT NULL,
  -- Made by the page for one payment, so sending it twice makes one bill.
  key TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  body JSONB NOT NULL,
  UNIQUE (restaurant_id, number),
  UNIQUE (restaurant_id, key)
);

CREATE INDEX bills_day ON bills (restaurant_id, business_day);

CREATE TABLE bill_payments (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  bill_id TEXT NOT NULL REFERENCES bills (id),
  kind TEXT NOT NULL CHECK (kind IN ('payment', 'refund')),
  method TEXT NOT NULL CHECK (method IN ('cash', 'upi', 'card')),
  paise INTEGER NOT NULL CHECK (paise > 0),
  -- The day the money moved: a refund counts on its own day, not the bill's.
  business_day DATE NOT NULL,
  key TEXT NOT NULL,
  at TIMESTAMPTZ NOT NULL,
  UNIQUE (restaurant_id, key)
);

CREATE INDEX bill_payments_day ON bill_payments (restaurant_id, business_day);
CREATE INDEX bill_payments_bill ON bill_payments (bill_id);

CREATE FUNCTION refuse_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION '% rows are never changed or removed', TG_TABLE_NAME;
END;
$$;

CREATE TRIGGER bills_kept BEFORE UPDATE OR DELETE ON bills FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bills_not_emptied BEFORE TRUNCATE ON bills FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bill_payments_kept BEFORE UPDATE OR DELETE ON bill_payments FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER bill_payments_not_emptied BEFORE TRUNCATE ON bill_payments FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
