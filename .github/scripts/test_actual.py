"""Exercise Actual Budget's snapshot while the server still has its databases open."""
import io
import runpy
import sqlite3
import tempfile
import unittest
import zipfile
from pathlib import Path

backup = runpy.run_path("kubernetes/apps/infrastructure/backups/files/snapshot-actual.py")
FILE, GROUP = "3c9d8e2a-1b2c-4d5e-8f90-123456789abc", "e6e1a196-15d7-4fd7-97ff-11b453469854"


def budget():
    with tempfile.TemporaryDirectory() as d:
        db = sqlite3.connect(Path(d) / "db.sqlite")
        db.execute("CREATE TABLE notes (note TEXT)")
        db.commit()
        db.close()
        raw = io.BytesIO()
        with zipfile.ZipFile(raw, "w") as z:
            z.write(Path(d) / "db.sqlite", "db.sqlite")
        return raw.getvalue()


class SnapshotTest(unittest.TestCase):
    def test_open_databases_and_damaged_budgets(self):
        with tempfile.TemporaryDirectory() as tmp:
            source, target = Path(tmp) / "live", Path(tmp) / "snapshot"
            (source / "server-files").mkdir(parents=True)
            (source / "user-files").mkdir()
            target.mkdir()
            blob = Path("user-files") / f"file-{FILE}.blob"
            (source / blob).write_bytes(budget())
            (source / ".migrate").write_text("[]")
            account = sqlite3.connect(source / "server-files" / "account.sqlite")
            group = sqlite3.connect(source / "user-files" / f"group-{GROUP}.sqlite")
            try:
                account.executescript(f"""
                    CREATE TABLE auth (method TEXT);
                    CREATE TABLE files (id TEXT, group_id TEXT, encrypt_keyid TEXT, deleted BOOLEAN DEFAULT FALSE);
                    INSERT INTO files (id, group_id) VALUES ('{FILE}', '{GROUP}');
                """)
                group.execute("CREATE TABLE messages_binary (timestamp TEXT)")
                group.commit()
                # A write still open on the live database: the copy has only what was committed.
                group.execute("BEGIN")
                group.execute("INSERT INTO messages_binary VALUES ('uncommitted')")
                backup["snapshot"](source, target)
            finally:
                group.rollback()
                account.close()
                group.close()
            self.assertEqual(backup["verify"](target), 1)
            self.assertEqual((target / ".migrate").read_text(), "[]")
            copy = sqlite3.connect(target / "user-files" / f"group-{GROUP}.sqlite")
            try:
                self.assertEqual(copy.execute("SELECT count(*) FROM messages_binary").fetchone(), (0,))
            finally:
                copy.close()
            self.assertFalse(list(target.rglob("*-journal")))
            (target / blob).write_bytes(b"not a zip")
            with self.assertRaises(Exception):
                backup["verify"](target)
            (target / blob).unlink()
            with self.assertRaises(ValueError):
                backup["verify"](target)


if __name__ == "__main__":
    unittest.main()
