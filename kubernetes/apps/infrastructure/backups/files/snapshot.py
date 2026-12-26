"""Stage a standalone Vaultwarden database and persistent files for restic."""
import shutil
import sqlite3
import sys
from contextlib import closing
from pathlib import Path


def verify(root):
    if not (root / "rsa_key.pem").stat().st_size:
        raise ValueError("empty signing key")
    with closing(sqlite3.connect(f"file:{root}/db.sqlite3?mode=ro&immutable=1", uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError("SQLite integrity check failed")
        db.execute("SELECT uuid FROM users LIMIT 1")
        for cipher, name, size in db.execute("SELECT cipher_uuid, id, file_size FROM attachments"):
            path = root / "attachments" / cipher / name
            if (not path.resolve().is_relative_to((root / "attachments").resolve())
                    or not path.is_file() or path.stat().st_size != size):
                raise ValueError("invalid attachment")


def snapshot(source, target):
    # Use SQLite's online backup API so committed WAL pages are included.
    with closing(sqlite3.connect(f"file:{source}/db.sqlite3?mode=ro", uri=True)) as live, \
            closing(sqlite3.connect(target / "db.sqlite3")) as copy:
        live.backup(copy, pages=256)
        copy.execute("PRAGMA journal_mode=DELETE")
    shutil.copyfile(source / "rsa_key.pem", target / "rsa_key.pem")
    for name in ("attachments", "sends"):
        if (source / name).is_dir():
            shutil.copytree(source / name, target / name, dirs_exist_ok=True)
    verify(target)


if __name__ == "__main__":
    if sys.argv[1:] == ["--verify"]:
        verify(Path("/restore/data/vaultwarden"))
        print("RESULT: vaultwarden can be restored: Vaultwarden database, key and attachments checked")
    else:
        snapshot(Path("/live"), Path("/snapshot"))
