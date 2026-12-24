# Encrypts /data here with restic, and sends it to the bucket. Fails if any file couldn't be read.
set -eu
code=0
restic cat config > /dev/null || code=$?
case $code in
  0) ;;
  10) restic init ;;    # nothing there yet. Any other error (wrong password, no network) stops here
  *) exit "$code" ;;
esac
restic unlock    # only locks left by a run that died
restic backup --host "$APP" /data
restic forget --host "$APP" --group-by host --keep-daily 7 --keep-weekly 4 --keep-monthly 6 --prune
restic check
echo "RESULT: $APP is backed up"
