"""Verify the offline game and the deployment files produced by build_game.py --site."""
import re
import subprocess
import sys
import unittest
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.robotparser import RobotFileParser
from zipfile import ZipFile

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
SITE = "https://1444eu.com/"
ASSETS = ("robots.txt", "sitemap.xml", "preview.png")


class ResourceLinks(HTMLParser):
    """Local SVG fragments and data URLs are self-contained. Credit links are optional clicks."""

    def __init__(self):
        super().__init__()
        self.dependencies = []
        self.links = []
        self.canonicals = []
        self.metadata = {}
        self.in_head = False

    def handle_starttag(self, tag, attrs):
        if tag == "head":
            self.in_head = True
        canonical = False
        if self.in_head and tag in ("link", "meta"):
            fields = dict(attrs)
            canonical = tag == "link" and fields.get("rel") == "canonical"
            if canonical:
                self.canonicals.append(fields.get("href"))
            if tag == "meta":
                key = fields.get("property") or fields.get("name")
                if key:
                    self.metadata.setdefault(key, []).append((fields.get("content") or "").strip())
        for name, value in attrs:
            if name not in ("src", "srcset", "href", "xlink:href", "poster", "action", "data"):
                continue
            if not value or value.startswith(("#", "data:")):
                continue
            if canonical and name == "href" and value == SITE:
                continue
            if tag == "a" and name == "href" and value.startswith("https://"):
                self.links.append(value)
            else:
                self.dependencies.append((tag, name, value))

    def handle_endtag(self, tag):
        if tag == "head":
            self.in_head = False


class SiteTests(unittest.TestCase):
    def check_package(self, output):
        expected = {"index.html": output, **{name: ROOT / "site" / name for name in ASSETS}}
        with ZipFile(output.parent / "1444-site.zip") as bundle:
            self.assertCountEqual(bundle.namelist(), expected.keys())
            self.assertIsNone(bundle.testzip())
            for name, source in expected.items():
                data = source.read_bytes()
                self.assertTrue((output.parent / "dist" / name).read_bytes() == data, f"Unexpected dist/{name}")
                self.assertTrue(bundle.read(name) == data, f"Unexpected {name} in the archive")

    def test_release_files_match_game(self):
        self.check_package(ROOT / "game.html")
        self.assertTrue(b"\r" not in (ROOT / "game.html").read_bytes(), "Release must use LF on every OS")

    def test_crawlers_and_sitemap(self):
        dist = ROOT / "dist"
        robots = RobotFileParser()
        robots.parse((dist / "robots.txt").read_text("utf-8").splitlines())
        self.assertEqual(robots.site_maps(), [SITE + "sitemap.xml"])
        for path in ("", "preview.png", "sitemap.xml"):
            self.assertTrue(robots.can_fetch("*", SITE + path), f"Crawlers blocked from /{path}")

        ns = "{http://www.sitemaps.org/schemas/sitemap/0.9}"
        sitemap = ET.parse(dist / "sitemap.xml").getroot()
        self.assertEqual(sitemap.tag, ns + "urlset")
        self.assertEqual([url.findtext(ns + "loc") for url in sitemap.findall(ns + "url")], [SITE])

    def test_search_and_social_metadata_in_static_html(self):
        source = ResourceLinks()
        source.feed((ROOT / "dist" / "index.html").read_text("utf-8"))
        source.close()
        self.assertEqual(source.canonicals, [SITE])
        for name in ("description", "og:title", "og:description", "og:image:alt"):
            self.assertEqual(len(source.metadata.get(name, [])), 1, name)
            self.assertTrue(source.metadata[name][0], name)
        for name, value in {
            "og:type": "website", "og:url": SITE, "og:image": SITE + "preview.png",
            "og:image:width": "1200", "og:image:height": "630", "twitter:card": "summary_large_image"
        }.items():
            self.assertEqual(source.metadata.get(name), [value], name)
        with Image.open(ROOT / "dist" / "preview.png") as preview:
            self.assertEqual(preview.format, "PNG")
            self.assertEqual(preview.size, (1200, 630))
            preview.verify()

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
