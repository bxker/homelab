# For the restore test: reads back and checks everything in the bucket, then puts the newest copy
# in /restore. $ONLY: just that part, for apps too big to unpack next to the real one.
set -eu
restic snapshots --host "$APP"
restic check --read-data
restic restore latest --host "$APP" --target /restore ${ONLY:+--include "$ONLY"}
