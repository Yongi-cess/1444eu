"""Verify the restricted publisher against a temporary site and simulated HTTPS."""
from io import BytesIO
import os
from pathlib import Path
import stat
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch
from urllib.error import HTTPError
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED, ZIP_STORED

import publish


OLD = b"<!doctype html><html>old</html>"
SITE = {
    "index.html": b"<!doctype html><html>new</html>",
    "robots.txt": b"User-agent: *\nAllow: /\nSitemap: https://1444eu.com/sitemap.xml\n",
    "sitemap.xml": (b'<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'
                    b'<url><loc>https://1444eu.com/</loc></url></urlset>'),
    "preview.png": b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRtest",
}


def package(files, compression=ZIP_DEFLATED):
    buffer = BytesIO()
    with ZipFile(buffer, "w", compression=compression) as archive:
        for name, body in files.items():
            archive.writestr(name, body)
    return buffer.getvalue()


def receive(payload, action="publish-site", commit="a" * 40):
    command = f"{action} {commit} {publish.digest(payload)}"
    return publish.receive(command, BytesIO(payload))[1]


class PublishTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for folder in ("www", "releases", "ci"):
            (self.root / folder).mkdir()
        (self.root / "ci/update.lock").touch()
        self.live = self.root / "www"
        (self.live / "index.html").write_bytes(OLD)
        self.backup = self.root / "releases/previous.zip"
        self.checked = []
        self.bad_file = None
        self.patch(publish, "SITE", self.root)
        self.patch(publish, "urlopen", self.https)
        self.patch(publish.time, "sleep", lambda _: None)
        if os.name == "nt":
            self.patch(publish, "acquire", lambda _: None)

    def patch(self, obj, name, value):
        scope = patch.object(obj, name, value)
        scope.start()
        self.addCleanup(scope.stop)

    def https(self, url, timeout):
        self.assertTrue(url.startswith(publish.ORIGIN))
        name = url.removeprefix(publish.ORIGIN) or "index.html"
        path = self.live / name
        if not path.exists():
            self.checked.append((name, 404))
            raise HTTPError(url, 404, "Missing", {}, None)
        self.checked.append((name, 200))
        data = path.read_bytes()
        if name == self.bad_file and data == SITE[name]:
            data = b"wrong bytes"
        response = BytesIO(data)
        response.url, response.status = url, 200
        return response

    def snapshot(self):
        return {p.name: p.read_bytes() for p in self.live.iterdir()}

    def test_built_site_matches_the_upload_protocol(self):
        project = Path(__file__).resolve().parents[1]
        archive = project / "1444-site.zip"
        if not archive.is_file():
            self.skipTest("No local build in this standalone publisher installation")
        files = receive(archive.read_bytes())
        self.assertEqual(publish.install(files), "Published")
        self.assertEqual(self.snapshot(), {name: (project / "dist" / name).read_bytes()
                                           for name in publish.FILES})

    def test_update_repeat_and_legacy_guard(self):
        files = receive(package(SITE))
        self.assertEqual(publish.install(files), "Published")
        self.assertEqual(self.snapshot(), SITE)
        self.assertCountEqual(self.checked, [(name, 200) for name in SITE])
        self.assertEqual(publish.install(receive(package(SITE, ZIP_STORED), commit="b"*64)),
                         "Already live")
        with ZipFile(self.backup) as backup:
            self.assertEqual(backup.namelist(), ["index.html"])
            self.assertEqual(backup.read("index.html"), OLD)
        if os.name == "posix":
            for path in self.live.iterdir():
                self.assertEqual(stat.S_IMODE(path.stat().st_mode), 0o644)
        with self.assertRaisesRegex(ValueError, "full publish-site"):
            publish.install(receive(OLD, "publish"))
        self.assertEqual(self.snapshot(), SITE)

    def test_legacy_and_initial_rollback(self):
        self.assertEqual(publish.install(receive(OLD, "publish")), "Already live")
        self.checked.clear()
        self.bad_file = "robots.txt"
        with self.assertRaisesRegex(SystemExit, "Restored"):
            publish.install(SITE)
        self.assertEqual(self.snapshot(), {"index.html": OLD})
        self.assertCountEqual(self.checked[-4:], [(name, 200 if name == "index.html" else 404)
                                                 for name in SITE])

    def test_all_files_restored_on_https_mismatch(self):
        before = {name: b"old " + data for name, data in SITE.items()}
        for name, data in before.items():
            (self.live / name).write_bytes(data)
        self.bad_file = "index.html"
        with self.assertRaisesRegex(SystemExit, "Restored"):
            publish.install(SITE)
        self.assertEqual(self.snapshot(), before)
        with ZipFile(self.backup) as backup:
            self.assertEqual({name: backup.read(name) for name in backup.namelist()}, before)

    def test_partial_install_failure_before_index_swap(self):
        original = os.replace
        written = []

        def replace(src, dest):
            if dest.parent == self.live:
                written.append(dest.name)
                if dest.name == "index.html":
                    raise PermissionError("test")
            return original(src, dest)

        with patch.object(publish.os, "replace", replace), self.assertRaisesRegex(SystemExit, "Restored"):
            publish.install(SITE)
        self.assertCountEqual(written[:-1], ["robots.txt", "sitemap.xml", "preview.png"])
        self.assertEqual(written[-1], "index.html")
        self.assertEqual(self.snapshot(), {"index.html": OLD})

    def test_reject_invalid_commands_and_archives(self):
        with self.assertRaises(SystemExit):
            publish.receive("publish-site " + "b"*40 + " " + "0"*64, BytesIO(package(SITE)))
        for payload, action in [(b"", "other"), (OLD, "publish-site"), (b"wrong", "publish")]:
            with self.assertRaises(SystemExit):
                receive(payload, action)
        symlink = ZipInfo("preview.png")
        symlink.external_attr = (stat.S_IFLNK | 0o777) << 16
        incomplete = dict(SITE)
        del incomplete["preview.png"]
        for bad in [incomplete, {**SITE, "extra": b"x"}, {**incomplete, "../preview.png": b"x"},
                    {**incomplete, symlink: SITE["preview.png"]}, {**SITE, "preview.png": b"bad"},
                    {**SITE, "index.html": b"broken"}, {**SITE, "sitemap.xml": b"<xml>"},
                    {**SITE, "robots.txt": b"x" * (publish.FILES["robots.txt"] + 1)}]:
            with self.assertRaises(SystemExit):
                receive(package(bad))
        self.assertEqual(self.snapshot(), {"index.html": OLD})
        self.assertFalse(self.backup.exists())


if __name__ == "__main__":
    unittest.main()
