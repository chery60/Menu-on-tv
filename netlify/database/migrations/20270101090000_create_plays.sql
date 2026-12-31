-- What each TV played (MT-31, ADR-018): a running count for each TV link, page load and hour. No token, no address and
-- nothing about who was there. A TV rewrites its current row every minute, so pages keep room to do that in place.
CREATE TABLE plays (
  link_id TEXT NOT NULL,
  hour TIMESTAMPTZ NOT NULL,
  -- One page load on a TV, under a random id it made.
  run_id TEXT NOT NULL,
  restaurant_id TEXT NOT NULL,
  screen_id TEXT NOT NULL,
  -- A replaced link keeps its id, and counts apart from the one before.
  link_made_at TIMESTAMPTZ NOT NULL,
  -- All plays in `slides`. The copy with more is the later one.
  plays INTEGER NOT NULL CHECK (plays > 0),
  -- Plays and seconds on screen by slide: {"promo:promo-1": [12, 84]}.
  slides JSONB NOT NULL,
  PRIMARY KEY (link_id, hour, run_id)
) WITH (fillfactor = 80);

CREATE INDEX plays_restaurant ON plays (restaurant_id, hour);
CREATE INDEX plays_hour ON plays (hour);
