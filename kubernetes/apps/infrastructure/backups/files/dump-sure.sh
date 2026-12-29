# The database, as one pg_dump archive (custom format): consistent while Sure keeps writing.
set -eu
pg_dump -h sure-postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" --format=custom --file=/database/sure.dump
pg_restore --list /database/sure.dump > /dev/null
