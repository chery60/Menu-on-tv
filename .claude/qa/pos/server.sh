#!/bin/sh
# The café's production server on port $1 with the data in $2, its clock moved so it is $3 (an ISO time) now. Runs until stopped.
cd "$(dirname "$0")/../../.." || exit 1
node -e 'require("fs").writeFileSync(process.argv[1], String(Date.parse(process.argv[2]) - Date.now()))' "$2/clock.txt" "$3"
for name in ACCOUNTS MENUS SCREENS PROMOS ORDERS ORDERING STOCK STOCK_LEVELS WAITLIST WORKSPACE; do
  export "${name}_DATA_FILE=$2/$(echo $name | tr 'A-Z' 'a-z').json"
done
export PHOTOS_DIR="$2/photos" STAGE_CLOCK="$2/clock.txt" NODE_OPTIONS="--require \"$PWD/.claude/qa/offline/clock.cjs\""
exec node node_modules/next/dist/bin/next start -p "$1"
