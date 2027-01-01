#!/bin/sh
# Runs the newest migration on a database that already has the café in $1 (a data folder with a trailing slash) and says what changed:
# nothing may, but for what the migration adds. Needs QA_POSTGRES_URL, and pg_dump on the path.
set -e
work=$(mktemp -d)
new=$(ls netlify/database/migrations | grep 'sql$' | sort | tail -1)
db=$(DATA_DIR=$1 MIGRATIONS_BUT=1 node .claude/qa/pos/to-postgres.mjs)
sums() { for t in documents orders bills bill_payments device_checkins; do psql -qAt "$db" -c "SELECT '$t', count(*), md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) FROM $t t"; done; }
sums > "$work/before"; pg_dump --schema-only --restrict-key=qa "$db" > "$work/schema-before"
start=$(node -p 'Date.now()')
psql -q -v ON_ERROR_STOP=1 -1 "$db" -f "netlify/database/migrations/$new"
echo "$new took $(( $(node -p 'Date.now()') - start )) ms on:"
sums > "$work/after"; pg_dump --schema-only --restrict-key=qa "$db" > "$work/schema-after"
cat "$work/after"
cmp "$work/before" "$work/after" && echo 'PASS  every row is as it was'
diff "$work/schema-before" "$work/schema-after" | grep '^<' && echo 'FAIL  something was taken away' || echo 'PASS  the schema only gained'
echo "$db"
