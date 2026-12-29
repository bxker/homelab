# Loads the newest copy into a throwaway PostgreSQL here, and counts what Sure keeps.
set -eu
export PGDATA=/tmp/pg PGHOST=/tmp PGUSER=check
initdb --username=check --auth=trust > /dev/null
pg_ctl --wait --log=/tmp/pg.log --options="-k /tmp -c listen_addresses=''" start > /dev/null
pg_restore --create --no-owner --no-privileges --exit-on-error --dbname=postgres /restore/data/database/sure.dump
db=$(pg_restore --list /restore/data/database/sure.dump | sed -n 's/^;[[:space:]]*dbname: //p')
count() { psql --dbname="$db" --no-align --tuples-only --command="SELECT count(*) FROM $1"; }
migrations=$(count schema_migrations)
[ "$migrations" -gt 0 ]
echo "RESULT: sure can be restored: migrations: $migrations, users: $(count users), accounts: $(count accounts), files: $(find /restore/data/files -type f 2> /dev/null | wc -l)"
