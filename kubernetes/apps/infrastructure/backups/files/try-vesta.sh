# Every archive must open, and the newest must have accounts and a household in it.
set -eu
cd /restore/data/backups
newest=
for f in vesta-????-??-??.tar.gz; do
  tar -tzf "$f" > /dev/null
  newest=$f
done
mkdir /tmp/newest
tar -xzf "$newest" -C /tmp/newest
cd /tmp/newest
jq -e 'length > 0' accounts.json > /dev/null
find . -name db.json | while read -r f; do jq -e 'length > 0' "$f" > /dev/null; done
homes=$(find . -name db.json | wc -l)
[ "$homes" -gt 0 ]
echo "RESULT: vesta can be restored: $newest, households: $homes, photos: $(find /restore/data/backups/photos -type f 2> /dev/null | wc -l)"
