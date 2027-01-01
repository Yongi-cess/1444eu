import json
import math
import unittest
from pathlib import Path

if __package__:
    from .hints import distance_bearing, feedback, letters, proximity, search_key
else:
    from hints import distance_bearing, feedback, letters, proximity, search_key

ROOT = Path(__file__).resolve().parents[1]


class HintTests(unittest.TestCase):
    def test_letters(self):
        self.assertEqual(letters(" 'Рю-кю 2"), {"length": 4, "initial": "Р"})
        self.assertEqual(letters("São Tomé")["length"], 7)
        self.assertEqual(search_key("Ryūkyū"), search_key("Ryu-kyu"))
        self.assertEqual(search_key("Йоши Ё"), "йошие")

    def test_map_edges_do_not_wrap(self):
        points = {"A": (0, 179), "B": (0, -179)}
        self.assertEqual(feedback("A", "B", points), dict(km=39808, direction="W", proximity=0))
        self.assertEqual(feedback("B", "A", points), dict(km=39808, direction="E", proximity=0))

    def test_mercator_scale_and_bearings(self):
        self.assertAlmostEqual(distance_bearing((0, 0), (60, 0))[0], 8390.35035, places=4)
        # A horizontal segment has the same width wherever it lies on the map.
        self.assertAlmostEqual(distance_bearing((60, 0), (60, 1))[0], 111.19508, places=4)
        points = {"A": (0, 0)}
        for compass, coords in zip("N NE E SE S SW W NW".split(),
                                  [(1,0),(1,1),(0,1),(-1,1),(-1,0),(-1,-1),(0,-1),(1,-1)]):
            points["B"] = coords
            self.assertEqual(feedback("A", "B", points)["direction"], compass)

    def test_extreme_scores(self):
        points = {"A": (0, 0), "B": (0, 0), "C": (0, 180), "D": (80, -180)}
        self.assertEqual(feedback("A", "B", points)["proximity"], 99)
        self.assertEqual(feedback("A", "A", points), dict(km=0, direction=None, proximity=100))
        self.assertEqual(feedback("A", "C", points), dict(km=20015, direction="E", proximity=0))
        self.assertEqual(feedback("C", "D", points)["proximity"], 0)

    def test_proximity_boundaries(self):
        # A half percentage point rounds up, including at the colour boundaries.
        for km, expected in (
            (0, 99), (300, 99), (301, 98),
            (5000, 75), (5100, 75), (5101, 74),
            (10000, 50), (10100, 50), (10101, 49),
            (15000, 25), (15100, 25), (15101, 24),
            (19700, 2), (19701, 1), (19999, 1), (20000, 0), (20001, 0),
        ):
            with self.subTest(km=km):
                self.assertEqual(proximity(km), expected)

    def test_proximity_uses_displayed_kilometres(self):
        for distance, km, expected in ((5100.4, 5100, 75), (19999.6, 20000, 0)):
            with self.subTest(distance=distance):
                points = {"A": (0, 0), "B": (0, math.degrees(distance / 6371.0088))}
                self.assertEqual(feedback("A", "B", points),
                                 dict(km=km, direction="E", proximity=expected))


class DatabaseTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.db = json.loads((ROOT / "countries.json").read_text("utf-8"))
        cls.rows = {c["tag"]: c for c in cls.db["countries"]}
        cls.report = json.loads((ROOT / "report.json").read_text("utf-8"))

    def test_data_and_search(self):
        self.assertEqual(len(self.rows), 10)
        self.assertEqual(self.db["rules"]["proximity_range_km"], 20000)
        self.assertEqual(self.report["hints"]["rules"], self.db["rules"])
        shapes = json.loads((ROOT / "silhouettes.json").read_text("utf-8"))
        for s in shapes:
            row = self.rows[s["tag"]]
            for key in ("area_px", "svg", "provinces"):
                self.assertEqual(row[key], s[key])
            self.assertTrue((ROOT / row["svg"]).is_file())
            self.assertIn(row["capital"]["province_id"], row["provinces"])
            for lang in ("ru", "en"):
                self.assertEqual(row["letters"][lang], letters(row["names"][lang]))
            for s in [row["tag"], *row["names"].values(), *row["aliases"]]:
                self.assertEqual(self.db["search_index"][search_key(s)], row["tag"])

    def test_neighbors_and_all_directions(self):
        for target, row in self.rows.items():
            self.assertEqual(set(row["from_guesses"]), self.rows.keys())
            self.assertEqual(len({n["tag"] for n in row["neighbors"]} - {target}), 2)
            for guess, info in row["from_guesses"].items():
                reverse = self.rows[guess]["from_guesses"][target]
                self.assertEqual(info["km"], reverse["km"])
                self.assertEqual(info["proximity"], reverse["proximity"])
                self.assertEqual(info["proximity"] == 100, guess == target)
                self.assertEqual(info["direction"] is None, guess == target)
        self.assertEqual(self.rows["CAS"]["from_guesses"]["POR"],
                         dict(km=593, direction="E", proximity=97))
        self.assertEqual([n["tag"] for n in self.rows["MOS"]["neighbors"]], ["TVE", "RYA"])
        self.assertEqual([n["tag"] for n in self.rows["RYU"]["neighbors"]], ["SMZ", "ITO"])

    def test_population(self):
        report = self.report["hints"]
        self.assertEqual(sum(report["size_counts"].values()), self.report["history"]["countries"])
        self.assertEqual(report["map_capitals"], report["area_population"])
        self.assertFalse(self.report["capitals"]["issues"])
        self.assertFalse(set(self.rows) & {r["tag"] for r in self.report["capitals"]["fallbacks"]})
        self.assertEqual(report["reference_check"]["adal_to_malacca"],
                         dict(km=6733, direction="E", proximity=66))


if __name__ == "__main__":
    unittest.main()
