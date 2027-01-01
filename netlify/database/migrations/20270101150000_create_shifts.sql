-- Shifts and the cash in the drawer (MT-118, ADR-017). Both tables are only ever added to, like bills: a wrong count is
-- counted again, and both are kept. Money is in paise.
CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  -- 1, 2, 3 and on for each restaurant: one drawer, so one shift at a time.
  number INTEGER NOT NULL CHECK (number > 0),
  -- The cash in the drawer, as someone typed it.
  start_paise BIGINT NOT NULL CHECK (start_paise >= 0),
  started_at TIMESTAMPTZ NOT NULL,
  -- Made by the page for one save, so sending it twice records it once.
  key TEXT NOT NULL,
  -- `DoneBy` in done-by.ts, with the name from that day.
  done_by JSONB NOT NULL,
  UNIQUE (restaurant_id, number),
  UNIQUE (restaurant_id, key)
);

CREATE TABLE shift_entries (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  restaurant_id TEXT NOT NULL,
  shift_id TEXT NOT NULL REFERENCES shifts (id),
  -- in and out: cash that wasn't a sale. count: what was in the drawer. end: what stays in it.
  kind TEXT NOT NULL CHECK (kind IN ('in', 'out', 'count', 'end')),
  paise BIGINT NOT NULL CHECK (paise >= 0),
  -- For in and out, what it was for. For the rest, why the count before this didn't match, if someone said.
  note TEXT,
  -- For count: the first or the second.
  turn SMALLINT,
  -- For count: what the shift came to at that moment, since orders are deleted after 30 days and a payment can arrive late.
  record JSONB,
  at TIMESTAMPTZ NOT NULL,
  key TEXT NOT NULL,
  done_by JSONB NOT NULL,
  UNIQUE (restaurant_id, key),
  CHECK (CASE WHEN kind IN ('in', 'out') THEN paise > 0 AND note IS NOT NULL ELSE TRUE END),
  CHECK (CASE WHEN kind = 'count' THEN turn IS NOT NULL AND turn IN (1, 2) AND record IS NOT NULL ELSE turn IS NULL AND record IS NULL END)
);

CREATE INDEX shift_entries_shift ON shift_entries (shift_id);
CREATE UNIQUE INDEX shift_entries_count ON shift_entries (shift_id, turn) WHERE kind = 'count';
CREATE UNIQUE INDEX shift_entries_end ON shift_entries (shift_id) WHERE kind = 'end';

CREATE TRIGGER shifts_kept BEFORE UPDATE OR DELETE ON shifts FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER shifts_not_emptied BEFORE TRUNCATE ON shifts FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
CREATE TRIGGER shift_entries_kept BEFORE UPDATE OR DELETE ON shift_entries FOR EACH ROW EXECUTE FUNCTION refuse_change();
CREATE TRIGGER shift_entries_not_emptied BEFORE TRUNCATE ON shift_entries FOR EACH STATEMENT EXECUTE FUNCTION refuse_change();
