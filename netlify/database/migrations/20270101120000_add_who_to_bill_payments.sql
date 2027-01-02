-- Who took this payment or gave it back, as they were called that day (MT-118, ADR-017): `DoneBy` in done-by.ts. Null when
-- it wasn't recorded. A bill's own row never changes and its orders go after 30 days, so a refund can only say it here.
ALTER TABLE bill_payments ADD COLUMN done_by JSONB;
