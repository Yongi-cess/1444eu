"""Restricted SSH command for 1444eu. Install separately as a root-owned file on Linux."""
import fcntl
import hashlib
import os
from pathlib import Path
import re
import shutil
import signal
import sys
import tempfile
import time
from urllib.request import urlopen


SITE = Path("/srv/1444eu")
LIMIT = 16 * 1024 * 1024


def digest(data):
    return hashlib.sha256(data).hexdigest()


def verify_site(expected):
    for attempt in range(3):
        try:
            with urlopen("https://1444eu.com/", timeout=10) as response:
                if (response.status != 200 or response.url != "https://1444eu.com/"
                        or digest(response.read(LIMIT + 1)) != expected):
                    raise ValueError("Unexpected HTTPS response")
            return
        except (OSError, ValueError):
            if attempt == 2:
                raise
            time.sleep(2)


def install(page, expected):
    live = SITE / "www/index.html"
    releases = SITE / "releases"
    # This file shares its inode with the manual installer's update.lock.
    with (SITE / "ci/update.lock").open("rb") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        current = live.read_bytes()
        if digest(current) == expected:
            verify_site(expected)
            return "Already live"
        with tempfile.TemporaryDirectory(dir=releases) as directory:
            candidate = Path(directory) / "index.html"
            backup = Path(directory) / "previous.html"
            candidate.write_bytes(page)
            if digest(candidate.read_bytes()) != expected:
                raise ValueError("Staged page failed verification")
            candidate.chmod(0o644)
            shutil.copyfile(live, backup)
            backup.chmod(0o644)
            if backup.read_bytes() != current:
                raise ValueError("Backup failed verification")
            previous = releases / "previous.html"
            os.replace(backup, previous)
            os.replace(candidate, live)
            try:
                verify_site(expected)
            except Exception:
                os.replace(previous, live)
                verify_site(digest(current))
                raise SystemExit("Failed HTTPS check. Restored the previous page.")
        return "Published"


def main():
    command = os.environ.get("SSH_ORIGINAL_COMMAND", "")
    match = re.fullmatch(r"publish ([a-f0-9]{40}(?:[a-f0-9]{24})?) ([a-f0-9]{64})", command)
    if not match:
        raise SystemExit("Expected a release commit and a SHA-256 digest")
    commit, expected = match.groups()
    os.umask(0o077)
    signal.alarm(90)
    page = sys.stdin.buffer.read(LIMIT + 1)
    signal.alarm(0)
    if (len(page) > LIMIT or digest(page) != expected
            or not page.startswith(b"<!doctype html>") or not page.rstrip().endswith(b"</html>")):
        raise SystemExit("Invalid page or digest")
    result = install(page, expected)
    print(f"{result}: {commit} ({expected})")


if __name__ == "__main__":
    main()
