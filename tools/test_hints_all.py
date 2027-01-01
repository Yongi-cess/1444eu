"""Check all 665 × 665 answers offline, without importing the generator."""
import base64
import csv
import json
import re
import unicodedata
import unittest
from bisect import bisect_left
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree

import numpy as np

ROOT = Path(__file__).resolve().parents[1]
GALLERY = ROOT / "gallery-all"
COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW", None]


class FullHintsTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = json.loads((GALLERY / "countries.json").read_text("utf-8"))
        cls.report = json.loads((GALLERY / "hints-report.json").read_text("utf-8"))
        cls.rows = cls.db["countries"]
        cls.tags = [c["tag"] for c in cls.rows]
        html = (GALLERY / "hints.html").read_text("utf-8")
        marker = re.search(r"const\s+db\s*=\s*(?=\{)", html)
        if not marker:
            raise ValueError("Missing embedded hint database")
        cls.page, _ = json.JSONDecoder().raw_decode(html, marker.end())
        raw = base64.b64decode(cls.page["matrix"], validate=True)
        layout = [("km", "<u2"), ("bearing", "u1"), ("percent", "u1")]
        cls.matrix = np.frombuffer(raw, dtype=layout).reshape(665, 665)

    def test_records_and_report(self):
        shapes = json.loads((GALLERY / "silhouettes.json").read_text("utf-8"))
        with (ROOT / "data/locations-all.csv").open(encoding="utf-8-sig", newline="") as stream:
            refs = list(csv.DictReader(stream))
        self.assertEqual(len(self.rows), 665)
        self.assertEqual(len(set(self.tags)), 665)
        self.assertCountEqual(self.tags, [s["tag"] for s in shapes])
        self.assertCountEqual(self.tags, [r["tag"] for r in refs])
        self.assertEqual(len({(float(r["lat"]), float(r["lon"])) for r in refs}), 665)
        report = self.report
        self.assertEqual((report["countries"], report["pairs"]), (665, 442225))
        self.assertEqual(report["rules"], self.db["rules"])
        self.assertEqual(report["reference_check"]["adal_to_malacca"],
                         dict(km=6733, direction="E", proximity=66))
        self.assertEqual(report["location_kinds"], Counter(r["kind"] for r in refs))
        self.assertEqual(report["proxy_tags"], sorted(r["tag"] for r in refs if r["kind"] == "proxy"))
        self.assertEqual(report["size_counts"], Counter(c["size"] for c in self.rows))
        refs = {r["tag"]: r for r in refs}
        shapes = {s["tag"]: s for s in shapes}
        limits = [173, 473, 1381, 4859]
        self.assertEqual(self.db["rules"]["size_max_px"], limits)
        for c in self.rows:
            tag = c["tag"]
            s, r = shapes[tag], refs[tag]
            with self.subTest(tag=tag):
                for key in ("provinces", "area_px", "svg", "continent"):
                    self.assertEqual(c[key], s[key])
                self.assertEqual(c["names"], {"en": s["name"], "ru": s["ru"]})
                rank = bisect_left(limits, s["area_px"])
                self.assertEqual(c["size"], ["tiny", "small", "medium", "large", "huge"][rank])
                self.assertIn(int(r["province"]), s["provinces"])
                cap = c["capital"]
                self.assertEqual(cap["province_id"], int(r["province"]))
                self.assertEqual((cap["lat"], cap["lon"]), (float(r["lat"]), float(r["lon"])))
                for key in ("game_name", "place", "kind", "source"):
                    self.assertEqual(cap[key], r[key])
                for lang, name in c["names"].items():
                    self.assertEqual(cap["names"][lang], r[lang])
                    letters = [ch for ch in unicodedata.normalize("NFC", name) if ch.isalpha()]
                    self.assertEqual(c["letters"][lang],
                                     dict(length=len(letters), initial=letters[0].upper()))

    def test_unambiguous_and_conflicting_answers(self):
        forms = defaultdict(dict)
        for c in self.rows:
            for label in [c["tag"], *c["names"].values(), *c["aliases"]]:
                text = unicodedata.normalize("NFD", label.casefold()).replace("и\u0306", "й")
                key = "".join(ch for ch in text if ch.isalnum())
                self.assertTrue(key)
                self.assertEqual(forms[key].setdefault(label, c["tag"]), c["tag"])
        conflicts = {k: v for k, v in forms.items() if len(set(v.values())) > 1}
        self.assertTrue(conflicts)
        self.assertEqual(self.db["ambiguous_keys"], conflicts)
        self.assertEqual(self.report["ambiguous_keys"], conflicts)
        unique = {k: next(iter(v.values())) for k, v in forms.items() if k not in conflicts}
        self.assertEqual(self.db["search_index"], unique)
        self.assertEqual(self.report["search_keys"], len(unique))

    def test_page_matches_every_json_answer(self):
        self.assertEqual(self.page["sizes"], self.db["rules"]["size_labels"])
        self.assertEqual(self.page["proximity_range_km"], self.db["rules"]["proximity_range_km"])
        for i, (c, card) in enumerate(zip(self.rows, self.page["countries"], strict=True)):
            with self.subTest(target=c["tag"]):
                for key in ("tag", "names", "capital", "size", "letters", "neighbors", "area_px"):
                    self.assertEqual(card[key], c[key])
                svg = ElementTree.parse(GALLERY / c["svg"]).getroot()
                self.assertEqual(card["path"], svg[0].get("d"))
                self.assertEqual(card["box"], svg.get("viewBox"))
                answers = c["from_guesses"]
                self.assertEqual(answers.keys(), set(self.tags))
                for tag, (km, bearing, percent) in zip(self.tags, self.matrix[i].tolist()):
                    if answers[tag] != dict(km=km, direction=COMPASS[bearing], proximity=percent):
                        self.fail(f"Embedded answer differs for {tag} → {c['tag']}")

    def test_distant_guesses_keep_their_map_directions(self):
        by_tag = dict(zip(self.tags, self.rows))
        for guess, target, km in (("MNG", "INN", 21018), ("HTK", "HWK", 24362)):
            with self.subTest(guess=guess, target=target):
                self.assertEqual(by_tag[target]["from_guesses"][guess],
                                 dict(km=km, direction="W", proximity=0))
                self.assertEqual(by_tag[guess]["from_guesses"][target],
                                 dict(km=km, direction="E", proximity=0))

    def test_mercator_and_nearest_neighbors(self):
        rules = self.db["rules"]
        self.assertEqual(rules["distance_method"], "mercator")
        self.assertEqual(rules["central_meridian_deg"], 0)
        self.assertIs(rules["wrap_longitude"], False)
        self.assertEqual(rules["earth_radius_km"], 6371.0088)
        self.assertEqual(rules["proximity_range_km"], 20000)
        # Independently project each capital with the log-tangent formula.
        # Rows are targets, columns are guesses. Keep the two map edges distinct.
        lat, lon = np.radians([(c["capital"]["lat"], c["capital"]["lon"]) for c in self.rows]).T
        y = np.log(np.tan(np.pi / 4 + lat / 2))
        east = lon[:, None] - lon[None, :]
        north = y[:, None] - y[None, :]
        km = 6371.0088 * np.hypot(east, north)
        displayed_km = np.rint(km)
        score = np.clip(np.floor((20000 - displayed_km) / 200 + 0.5), 1, 99)
        score[displayed_km >= 20000] = 0
        np.fill_diagonal(score, 100)
        bearing = 90 - np.degrees(np.arctan2(north, east))
        sector = np.floor((bearing + 22.5) / 45) % 8
        np.fill_diagonal(sector, 8)
        for key, expected in (("km", displayed_km), ("percent", score), ("bearing", sector)):
            np.testing.assert_array_equal(self.matrix[key], expected, err_msg=key)
            if key != "bearing":
                np.testing.assert_array_equal(self.matrix[key], self.matrix[key].T)
        # Rank before rounding to kilometres, excluding each row's own capital.
        for i, (a, b) in enumerate(np.argsort(km, axis=1)[:, 1:3]):
            expected = [dict(tag=self.tags[j], names=self.rows[j]["names"], km=round(km[i, j]))
                        for j in (a, b)]
            self.assertEqual(self.rows[i]["neighbors"], expected, self.tags[i])


if __name__ == "__main__":
    unittest.main()
