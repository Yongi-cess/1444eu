"""Restricted SSH command for 1444eu. Install separately as a root-owned file on Linux."""
import hashlib
from http.client import HTTPException
from io import BytesIO
import os
from pathlib import Path
import re
import signal
import stat
import sys
import tempfile
import time
from urllib.error import HTTPError
from urllib.request import urlopen
from xml.etree import ElementTree
from zipfile import BadZipFile, ZipFile, ZIP_DEFLATED, ZIP_STORED
from zlib import error as ZlibError


SITE = Path("/srv/1444eu")
ORIGIN = "https://1444eu.com/"
LIMIT = 24 * 1024 * 1024
# This order applies to both installation and rollback. Publish the page last.
FILES = {
    "preview.png": 5 * 1024 * 1024,
    "sitemap.xml": 128 * 1024,
    "robots.txt": 128 * 1024,
    "index.html": 16 * 1024 * 1024,
}


def digest(data):
    return hashlib.sha256(data).hexdigest()


def unpack(payload):
    # Read only fixed, regular file names. No ZIP paths or permissions are applied.
    with ZipFile(BytesIO(payload)) as archive:
        if len(archive.infolist()) != len(FILES) or set(archive.namelist()) != FILES.keys():
            raise ValueError("Unexpected release file list")
        files = {}
        for name, limit in FILES.items():
            info = archive.getinfo(name)
            if (info.orig_filename != name or info.flag_bits & 1
                    or info.compress_type not in (ZIP_STORED, ZIP_DEFLATED)
                    or stat.S_IFMT(info.external_attr >> 16) not in (0, stat.S_IFREG)
                    or info.external_attr & 0x10 or not 0 < info.file_size <= limit):
                raise ValueError(f"Invalid ZIP entry: {name}")
            with archive.open(info) as member:
                files[name] = member.read(limit + 1)
            if len(files[name]) != info.file_size:
                raise ValueError(f"Incomplete ZIP entry: {name}")
    if not files["preview.png"].startswith(b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR"):
        raise ValueError("Expected a PNG preview")
    robots = files["robots.txt"].decode("utf-8").splitlines()
    if f"Sitemap: {ORIGIN}sitemap.xml" not in robots:
        raise ValueError("Missing sitemap in robots.txt")
    sitemap = files["sitemap.xml"].decode("utf-8")
    if "<!DOCTYPE" in sitemap:
        raise ValueError("Unexpected sitemap declaration")
    root = ElementTree.fromstring(sitemap)
    ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
    if root.tag != ns + "urlset" or [e.text for e in root.findall(f"{ns}url/{ns}loc")] != [ORIGIN]:
        raise ValueError("Expected a single canonical sitemap URL")
    return files


def verify_site(files):
    # A rollback to a pre-SEO version must leave the three new URLs absent.
    for name in FILES:
        url = ORIGIN if name == "index.html" else ORIGIN + name
        expected = files.get(name)
        for attempt in range(3):
            try:
                with urlopen(url, timeout=10) as response:
                    if (expected is None or response.status != 200 or response.url != url
                            or response.read(len(expected) + 1) != expected):
                        raise ValueError(f"Unexpected HTTPS response for {name}")
                break
            except (OSError, HTTPException, ValueError) as error:
                if isinstance(error, HTTPError):
                    error.close()
                    if expected is None and error.code == 404 and error.url == url:
                        break
                if attempt == 2:
                    raise
                time.sleep(2)


def acquire(lock):
    # Never deploy without the Linux lock shared with the manual installer.
    import fcntl
    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)


def stage(path, data):
    path.write_bytes(data)
    if path.read_bytes() != data:
        raise ValueError("Staged file failed verification")
    path.chmod(0o644)


def install(files):
    live = SITE / "www"
    releases = SITE / "releases"
    with (SITE / "ci/update.lock").open("rb") as lock:
        acquire(lock)
        current = {}
        for name in FILES:
            path = live / name
            if path.is_symlink():
                raise ValueError(f"Unexpected link: {name}")
            if path.exists() or name == "index.html":
                current[name] = path.read_bytes()
        if current.keys() - files.keys():
            raise ValueError("This site requires a full publish-site release")
        if current == files:
            verify_site(files)
            return "Already live"

        # www is a Docker bind mount. Stage all replacements on its filesystem
        # but outside the document root, including the files needed for rollback.
        with tempfile.TemporaryDirectory(dir=releases) as directory:
            tmp = Path(directory)
            backup = tmp / "previous.zip"
            with ZipFile(backup, "x") as archive:
                for name, data in current.items():
                    archive.writestr(name, data)
            with ZipFile(backup) as archive:
                for name, data in current.items():
                    if archive.read(name) != data:
                        raise ValueError("Backup failed verification")
                    stage(tmp / (name + ".old"), data)
            changed = [name for name in FILES if files.get(name) != current.get(name)]
            for name in changed:
                stage(tmp / name, files[name])
            os.replace(backup, releases / "previous.zip")
            replaced = []
            try:
                for name in changed:
                    os.replace(tmp / name, live / name)
                    replaced.append(name)
                verify_site(files)
            except Exception as error:
                for name in replaced:
                    if name in current:
                        os.replace(tmp / (name + ".old"), live / name)
                    else:
                        (live / name).unlink()
                verify_site(current)
                raise SystemExit(f"Restored the previous site after {error}") from error
        return "Published"


def receive(command, stream):
    match = re.fullmatch(r"(publish-site|publish) ([a-f0-9]{40}(?:[a-f0-9]{24})?) ([a-f0-9]{64})", command)
    if not match:
        raise SystemExit("Expected a release commit and a SHA-256 digest")
    action, commit, expected = match.groups()
    limit = LIMIT if action == "publish-site" else FILES["index.html"]
    payload = stream.read(limit + 1)
    if len(payload) > limit or digest(payload) != expected:
        raise SystemExit("Invalid release size or digest")
    try:
        files = unpack(payload) if action == "publish-site" else {"index.html": payload}
    except (BadZipFile, ElementTree.ParseError, ValueError, ZlibError, NotImplementedError) as error:
        raise SystemExit(f"Invalid release: {error}") from error
    page = files["index.html"]
    if not page.startswith(b"<!doctype html>") or not page.rstrip().endswith(b"</html>"):
        raise SystemExit("Invalid page")
    return commit, files


if __name__ == "__main__":
    os.umask(0o077)
    signal.alarm(90)
    commit, files = receive(os.environ.get("SSH_ORIGINAL_COMMAND", ""), sys.stdin.buffer)
    signal.alarm(0)
    # Finish verification or rollback even if the SSH client disconnects.
    signal.signal(signal.SIGHUP, signal.SIG_IGN)
    print(f"{install(files)}: {commit}")
