"""Verify the standalone gallery against the 1444 prototype, without EU4."""
from collections import Counter
import json
import re
import unittest
import xml.etree.ElementTree as ET
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
GALLERY = ROOT / "gallery-all"


def double_areas(raw):
    """Twice the signed area of each pixel-edge polygon, negative for holes."""
    for ring in raw.removesuffix("Z").split("Z"):
        points = [tuple(map(int, p.split())) for p in ring.removeprefix("M").split("L")]
        yield sum(x * v - y * u for (x, y), (u, v) in zip(points, points[1:] + points[:1]))


class GalleryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.report = json.loads((GALLERY / "report.json").read_text("utf-8"))
        cls.catalog = json.loads((GALLERY / "silhouettes.json").read_text("utf-8"))
        cls.shapes = {s["tag"]: s for s in cls.catalog}
        page = (GALLERY / "index.html").read_text("utf-8")
        marker = re.search(r"const\s+countries\s*=\s*(?=\[)", page)
        if not marker:
            raise ValueError("Missing embedded country list")
        cls.cards, _ = json.JSONDecoder().raw_decode(page, marker.end())

    def test_all_owners_and_provinces(self):
        original = json.loads((ROOT / "report.json").read_text("utf-8"))
        for key in ("game", "history"):
            self.assertEqual(self.report[key], original[key])
        history = self.report["history"]
        self.assertEqual(len(self.catalog), 665)
        self.assertEqual(len(self.shapes), len(self.catalog))
        counts = {tag: len(s["provinces"]) for tag, s in self.shapes.items()}
        self.assertEqual(counts, history["provinces_per_country"])
        ids = [pid for s in self.catalog for pid in s["provinces"]]
        self.assertEqual(len(ids), history["owned"])
        self.assertEqual(len(set(ids)), len(ids))
        self.assertEqual(sum(s["area_px"] for s in self.catalog), 1_824_675)
        self.assertEqual({p.stem for p in (GALLERY / "silhouettes").glob("*.svg")},
                         self.shapes.keys())

    def test_prototype_shapes_unchanged(self):
        for old in json.loads((ROOT / "silhouettes.json").read_text("utf-8")):
            with self.subTest(tag=old["tag"]):
                new = self.shapes[old["tag"]]
                for key in ("provinces", "area_px", "bounds", "parts", "holes"):
                    self.assertEqual(new[key], old[key])
                self.assertEqual((GALLERY / new["svg"]).read_text("utf-8"),
                                 (ROOT / old["svg"]).read_text("utf-8"))

    def test_gallery_labels_and_report(self):
        labels = json.loads((ROOT / "data" / "gallery-ru.json").read_text("utf-8"))
        base = json.loads((ROOT / "data" / "names.json").read_text("utf-8"))
        labels.update(base["neighbors_ru"])
        labels.update({tag: value["ru"] for tag, value in base["playable"].items()})
        self.assertEqual({c["tag"]: c["ru"] for c in self.cards}, labels)
        summary = self.report["catalog"]
        self.assertTrue(summary["valid"])
        self.assertEqual(summary["russian_names"], len(self.cards))
        groups = Counter(c["continent"] for c in self.cards)
        self.assertEqual(set(groups), {"europe", "asia", "africa", "north_america",
                                       "south_america", "oceania"})
        self.assertEqual(groups, summary["by_continent"])
        self.assertEqual(summary["area_difference_px"], 0)
        self.assertEqual(summary["owned_area_px"], sum(c["area"] for c in self.cards))

    def test_embedded_cards_and_vector_files(self):
        self.assertCountEqual([c["tag"] for c in self.cards], list(self.shapes))
        for c in self.cards:
            with self.subTest(tag=c["tag"]):
                s = self.shapes[c["tag"]]
                self.assertTrue(c["name"].strip())
                self.assertTrue(c["ru"].strip())
                self.assertEqual(c["ru"], s["ru"])
                self.assertEqual(c["continent"], s["continent"])
                self.assertEqual(c["name"], s["name"])
                self.assertEqual(c["count"], len(s["provinces"]))
                self.assertEqual(c["area"], s["area_px"])
                self.assertGreater(c["area"], 0)
                x, y, w, h = s["bounds"]
                self.assertEqual((c["w"], c["h"]), (w, h))
                self.assertTrue(0 <= x < x + w <= self.report["map"]["width"])
                self.assertTrue(0 <= y < y + h <= self.report["map"]["height"])
                areas2 = list(double_areas(c["raw"]))
                self.assertEqual(sum(areas2), 2 * c["area"])
                self.assertEqual((c["parts"], c["holes"]), (s["parts"], s["holes"]))
                self.assertEqual(sum(a > 0 for a in areas2), s["parts"])
                self.assertEqual(sum(a < 0 for a in areas2), s["holes"])
                self.assertEqual(c["path"].count("Z"), s["parts"] + s["holes"])
                self.assertEqual(s["svg"], f'silhouettes/{c["tag"]}.svg')
                svg = ET.parse(GALLERY / s["svg"]).getroot()
                self.assertEqual(svg.get("viewBox"), f"0 0 {w} {h}")
                path = svg.find("{http://www.w3.org/2000/svg}path")
                self.assertEqual(path.get("fill"), "currentColor")
                self.assertEqual(path.get("fill-rule"), "evenodd")
                self.assertEqual(path.get("d"), c["path"])


if __name__ == "__main__":
    unittest.main()
