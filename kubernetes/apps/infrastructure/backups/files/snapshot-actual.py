"""Stage a consistent copy of Actual Budget's /data for restic, or check a restored one.

server-files/account.sqlite: the server password, sessions and the list of budgets.
user-files/file-<id>.blob: each budget, a zip (or encrypted, if end-to-end encryption is on).
user-files/group-<id>.sqlite: each budget's changes since that file was uploaded.
"""
import shutil
import sqlite3
import sys
import zipfile
from contextlib import closing
from pathlib import Path

SKIP = ("-journal", "-wal", "-shm")


def check_db(path):
    with closing(sqlite3.connect(f"file:{path}?mode=ro&immutable=1", uri=True)) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise ValueError(f"SQLite integrity check failed: {path.name}")
        return db.execute("SELECT name FROM sqlite_master WHERE type = 'table'").fetchall()


def verify(root):
    """Every budget the server lists is there and opens. Returns how many there are."""
    account = root / "server-files" / "account.sqlite"
    check_db(account)
    with closing(sqlite3.connect(f"file:{account}?mode=ro&immutable=1", uri=True)) as db:
        db.execute("SELECT method FROM auth LIMIT 1")
        files = db.execute("SELECT id, group_id, encrypt_keyid FROM files WHERE NOT deleted").fetchall()
    users = (root / "user-files").resolve()
    for file_id, group_id, key in files:
        blob = root / "user-files" / f"file-{file_id}.blob"
        if not blob.resolve().is_relative_to(users) or not blob.is_file() or not blob.stat().st_size:
            raise ValueError("missing budget file")
        if key is None:
            with zipfile.ZipFile(blob) as z:
                if z.testzip() is not None or "db.sqlite" not in z.namelist():
                    raise ValueError("damaged budget file")
        group = root / "user-files" / f"group-{group_id}.sqlite"
        if group.exists() and ("messages_binary",) not in check_db(group):
            raise ValueError("damaged budget changes")
    return len(files)


def snapshot(source, target):
    for path in sorted(source.rglob("*")):
        to = target / path.relative_to(source)
        if path.is_dir():
            to.mkdir(parents=True, exist_ok=True)
        elif path.name.endswith(".sqlite"):
            # SQLite's online backup API: a consistent copy while the server keeps writing.
            with closing(sqlite3.connect(f"file:{path}?mode=ro", uri=True)) as live, \
                    closing(sqlite3.connect(to)) as copy:
                live.backup(copy, pages=256)
        elif not path.name.endswith(SKIP):
            shutil.copyfile(path, to)
    verify(target)


if __name__ == "__main__":
    if sys.argv[1:2] == ["--verify"]:
        # The restore test's folder, or where you restored a copy by hand
        budgets = verify(Path(sys.argv[2] if len(sys.argv) > 2 else "/restore/data/actual"))
        print(f"RESULT: actual can be restored: account database checked, budgets: {budgets}")
    else:
        snapshot(Path("/live"), Path("/snapshot"))
