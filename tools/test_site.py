"""Verify the offline game and the deployment files produced by build_game.py --site."""
import re
import subprocess
import sys
import unittest
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


class ResourceLinks(HTMLParser):
    """Local SVG fragments and data URLs are self-contained. Credit links are optional clicks."""

    def __init__(self):
        super().__init__()
        self.dependencies = []
        self.links = []

    def handle_starttag(self, tag, attrs):
        for name, value in attrs:
            if name not in ("src", "srcset", "href", "xlink:href", "poster", "action", "data"):
                continue
            if not value or value.startswith(("#", "data:")):
                continue
            if tag == "a" and name == "href" and value.startswith("https://"):
                self.links.append(value)
            else:
                self.dependencies.append((tag, name, value))


class SiteTests(unittest.TestCase):
    def check_package(self, output):
        game = output.read_bytes()
        index = output.parent / "dist" / "index.html"
        self.assertTrue(index.read_bytes() == game, "dist/index.html differs from the game")
        with ZipFile(output.parent / "1444-site.zip") as bundle:
            self.assertEqual(bundle.namelist(), ["index.html"])
            self.assertIsNone(bundle.testzip())
            self.assertTrue(bundle.read("index.html") == game, "Archive contains a different page")

    def test_release_files_match_game(self):
        self.check_package(ROOT / "game.html")
        self.assertNotIn(b"\r", (ROOT / "game.html").read_bytes(), "Release must use LF on every OS")

    def test_standalone_page_has_no_build_paths_or_resource_dependencies(self):
        page = (ROOT / "dist" / "index.html").read_text("utf-8")
        self.assertTrue(page.startswith("<!doctype html>") and page.rstrip().endswith("</html>"))
        self.assertIsNone(re.search(r"/\*[A-Z_]+\*/", page), "Unfilled game template marker")
        self.assertIsNone(re.search(
            r"file://|\b[a-z]:[\\/]|\.\.[\\/]|localhost\b|127\.0\.0\.1|"
            r"(?:tools|gallery-all|silhouettes|data)[\\/][\w.-]+\.(?:py|js|json|csv|svg|html)|"
            r"provinces\.bmp|definition\.csv|default\.map|@import\b|\bfetch\s*\(", page, re.I))
        for url in re.findall(r"""\burl\(\s*['"]?([^'")]+)""", page, re.I):
            self.assertTrue(url.startswith(("#", "data:")), url)
        resources = ResourceLinks()
        resources.feed(page)
        resources.close()
        self.assertEqual(resources.dependencies, [])
        self.assertIn("https://www.geonames.org/export/", resources.links)
        self.assertIn("https://creativecommons.org/licenses/by/4.0/", resources.links)

    def test_custom_build_preserves_unrelated_files_and_excludes_them_from_zip(self):
        with TemporaryDirectory() as temporary:
            folder = Path(temporary)
            output = folder / "offline.html"
            dist = folder / "dist"
            dist.mkdir()
            personal = dist / "private.txt"
            personal.write_bytes(b"keep this out of the release")
            subprocess.run([sys.executable, "-B", str(ROOT / "tools" / "build_game.py"),
                            "--out", str(output), "--site"], check=True, stdout=subprocess.PIPE)
            self.check_package(output)
            self.assertEqual(personal.read_bytes(), b"keep this out of the release")


if __name__ == "__main__":
    unittest.main()
