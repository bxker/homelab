"""Exercise the SQLite snapshot while a writer still has the WAL open."""
import runpy
import sqlite3
import tempfile
import unittest
from pathlib import Path

backup = runpy.run_path("kubernetes/apps/infrastructure/backups/files/snapshot.py")


class SnapshotTest(unittest.TestCase):
    def test_wal_and_attachment_recovery(self):
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "live"
            target = Path(tmp) / "snapshot"
            attachment = Path("attachments/cipher/item")
            (source / attachment).parent.mkdir(parents=True)
            (source / attachment).write_bytes(b"abc")
            (source / "rsa_key.pem").write_bytes(b"test key")
            target.mkdir()
            live = sqlite3.connect(source / "db.sqlite3")
            try:
                live.executescript("""
                    PRAGMA journal_mode=WAL;
                    CREATE TABLE users(uuid TEXT);
                    CREATE TABLE attachments(cipher_uuid TEXT, id TEXT, file_size INTEGER);
                    INSERT INTO attachments VALUES('cipher', 'item', 3);
                    INSERT INTO users VALUES('from-wal');
                """)
                backup["snapshot"](source, target)
            finally:
                live.close()
            copy = sqlite3.connect(target / "db.sqlite3")
            try:
                self.assertEqual(copy.execute("SELECT uuid FROM users").fetchone(), ("from-wal",))
            finally:
                copy.close()
            self.assertEqual((target / attachment).read_bytes(), b"abc")
            (target / attachment).write_bytes(b"a")
            with self.assertRaises(ValueError):
                backup["verify"](target)
            (target / attachment).unlink()
            with self.assertRaises(ValueError):
                backup["verify"](target)


if __name__ == "__main__":
    unittest.main()
