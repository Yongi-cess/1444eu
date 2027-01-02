"""Exercise the Linux publisher in a temporary directory, without contacting the live site."""
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

import publish


class PublishTests(unittest.TestCase):
    def setUp(self):
        temporary = TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for folder in ("www", "releases", "ci"):
            (self.root / folder).mkdir()
        (self.root / "ci/update.lock").touch()
        self.live = self.root / "www/index.html"
        self.live.write_bytes(b"old")
        self.backup = self.root / "releases/previous.html"
        scope = patch.object(publish, "SITE", self.root)
        scope.start()
        self.addCleanup(scope.stop)

    @patch.object(publish, "verify_site")
    def test_update_and_repeat(self, verify):
        page = b"new"
        checksum = publish.digest(page)
        self.assertEqual(publish.install(page, checksum), "Published")
        self.assertEqual(publish.install(page, checksum), "Already live")
        self.assertEqual(self.backup.read_bytes(), b"old")
        self.assertEqual(self.live.read_bytes(), page)
        self.assertEqual(self.live.stat().st_mode & 0o777, 0o644)
        self.assertEqual(verify.call_count, 2)

    @patch.object(publish, "verify_site", side_effect=[ValueError("mismatch"), None])
    def test_rollback(self, verify):
        with self.assertRaisesRegex(SystemExit, "Restored"):
            publish.install(b"bad", publish.digest(b"bad"))
        self.assertEqual(self.live.read_bytes(), b"old")
        verify.assert_called_with(publish.digest(b"old"))

    def test_bad_digest(self):
        with self.assertRaises(ValueError):
            publish.install(b"truncated", publish.digest(b"good"))
        self.assertEqual(self.live.read_bytes(), b"old")
        self.assertFalse(self.backup.exists())


if __name__ == "__main__":
    unittest.main()
