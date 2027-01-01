-- What the shift before this one should have held when this one started over it, because nobody counted it (MT-118): the
-- same record a count keeps. Null when that shift was counted, when there was none, or when it couldn't be worked out.
ALTER TABLE shifts ADD COLUMN passed_over JSONB;
