# The database first, then the files: a file newer than the database is only unused, not missing.
set -eu
# lost+found is the volume's own folder. MariaDB takes it for a database, but can't create one by
# that name, so with it in the dump nothing after it would load.
mariadb-dump -h seafile-mariadb -uroot --single-transaction --all-databases \
  '--ignore-database=#mysql50#lost+found' > /database/all.sql
tail -n 1 /database/all.sql | grep -q 'Dump completed'
