# Loads the database copy into an empty server. The files themselves were read back and checked
# before this (fetch.sh), but not unpacked.
set -eu
mariadb-install-db --datadir=/tmp/db --auth-root-authentication-method=normal > /dev/null
mariadbd --datadir=/tmp/db --socket=/tmp/s --pid-file=/tmp/pid --skip-networking > /tmp/log 2>&1 &
for _ in $(seq 60); do mariadb-admin --socket=/tmp/s -uroot ping > /dev/null 2>&1 && break; sleep 1; done
mariadb --socket=/tmp/s -uroot < /restore/data/database/all.sql
count() {
  db=$(mariadb --socket=/tmp/s -uroot -N -e "SELECT table_schema FROM information_schema.tables WHERE table_name = '$1'")
  mariadb --socket=/tmp/s -uroot -N -e "SELECT COUNT(*) FROM \`$db\`.\`$1\`"
}
users=$(count EmailUser)
libraries=$(count Repo)
[ "$users" -gt 0 ]
echo "RESULT: seafile's database can be restored: users: $users, libraries: $libraries"
