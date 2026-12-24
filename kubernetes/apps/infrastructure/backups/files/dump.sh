# The database first, then the files: a file newer than the database is only unused, not missing.
set -eu
mariadb-dump -h seafile-mariadb -uroot --single-transaction --all-databases > /database/all.sql
tail -n 1 /database/all.sql | grep -q 'Dump completed'
