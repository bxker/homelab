"""Fills Pino's empty volumes from the old "eavesfold" ones, before Pino starts.

Does nothing when there is data already. Otherwise Pino doesn't start until the copy is complete:
starting empty would look like everything was lost. Files land in .copy folders, are checked
against the sender's SHA-256 list, and only then move into place, accounts.json last, since that is
what says "there is data already".
"""
import hashlib
import json
import os
import shutil
import sys
import tarfile
import time
import urllib.request

SOURCE = os.environ["SOURCE"]
ROOTS = {"data": os.environ.get("DATA", "/data"), "backups": os.environ.get("BACKUPS", "/backups")}
MARKER = os.path.join(ROOTS["data"], "accounts.json")
WAIT = float(os.environ.get("WAIT", "5"))


def places(name):
    """Where a file waits until all are there, and where it goes then."""
    top, _, rest = name.partition("/")
    if top not in ROOTS or any(p in ("", ".", "..") for p in rest.split("/")):
        raise ValueError(f"unexpected name {name!r}")
    return os.path.join(ROOTS[top], ".copy", rest), os.path.join(ROOTS[top], rest)


def clear():
    for root in ROOTS.values():
        shutil.rmtree(os.path.join(root, ".copy"), ignore_errors=True)


def copy():
    clear()
    sums, want = {}, None
    with urllib.request.urlopen(SOURCE, timeout=60) as r, tarfile.open(fileobj=r, mode="r|") as tar:
        for m in tar:
            if m.name == "SHA256":
                want = json.load(tar.extractfile(m))
                continue
            if not m.isreg():
                raise ValueError(f"{m.name!r} is not a plain file")
            tmp, _ = places(m.name)
            os.makedirs(os.path.dirname(tmp), exist_ok=True)
            h, src = hashlib.sha256(), tar.extractfile(m)
            with open(os.open(tmp, os.O_CREAT | os.O_WRONLY | os.O_TRUNC, m.mode & 0o777), "wb") as out:
                while b := src.read(1 << 20):
                    h.update(b)
                    out.write(b)
                out.flush()
                os.fsync(out.fileno())
            os.utime(tmp, (m.mtime, m.mtime))
            sums[m.name] = h.hexdigest()
    if want is None or sums != want:
        raise ValueError("the copy is incomplete or damaged")
    if "data/accounts.json" not in sums:
        raise ValueError("the old volume has no accounts.json")
    for name in sorted(sums, key=lambda n: n == "data/accounts.json"):
        tmp, final = places(name)
        os.makedirs(os.path.dirname(final), exist_ok=True)
        os.replace(tmp, final)
    clear()
    print(f"copied and checked {len(sums)} files", flush=True)


if os.path.exists(MARKER):
    print("there is data already, nothing to copy", flush=True)
    sys.exit()
while True:
    try:
        copy()
        break
    except Exception as e:  # not ready yet, or cut off: from the start again
        print(f"not copied yet, trying again: {e}", flush=True)
        time.sleep(WAIT)
