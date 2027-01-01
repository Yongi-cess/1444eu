"""Verify the bundled world and country masks without a local EU4 installation."""
import json
import re
import unittest
from pathlib import Path

import numpy as np

if __package__:
    from .contours import area2, spans
else:
    from contours import area2, spans

GALLERY = Path(__file__).resolve().parents[1] / "gallery-all"


def decode_ring(path):
    start, *steps = re.split(r"(?=[hlv])", path.removeprefix("M"))
    x, y = map(float, start.split())
    points = [(x, y)]
    for step in steps:
        if step[0] == "h":
            x += float(step[1:])
        elif step[0] == "v":
            y += float(step[1:])
        else:
            dx, dy = map(float, step[1:].split())
            x, y = x + dx, y + dy
        points.append((x, y))
    return points


def fill(mask, points):
    for y, xs in spans(points).items():
        for left, right in zip(xs[::2], xs[1::2], strict=True):
            mask[y, left:right] ^= True


class WorldTests(unittest.TestCase):
    def test_world_and_anchors(self):
        world = json.loads((GALLERY / "world.json").read_text("utf-8"))
        self.assertEqual((world["width"], world["height"]), (5632, 2048))
        land = np.zeros((world["height"], world["width"]), dtype=bool)
        areas = []
        for path in world["land"].removesuffix("Z").split("Z"):
            points = decode_ring(path)
            areas.append(area2(points))
            fill(land, points)
        self.assertEqual(sum(a > 0 for a in areas), 1250)
        self.assertEqual(sum(a < 0 for a in areas), 150)
        self.assertEqual(land.sum(), 4_050_231)

        # The gallery embeds exact, unrounded outlines in local country coordinates.
        page = (GALLERY / "index.html").read_text("utf-8")
        marker = re.search(r"const\s+countries\s*=\s*(?=\[)", page)
        cards, _ = json.JSONDecoder().raw_decode(page, marker.end())
        raw = {card["tag"]: card["raw"] for card in cards}
        catalog = json.loads((GALLERY / "silhouettes.json").read_text("utf-8"))
        self.assertEqual(len(world["anchors"]), 665)
        self.assertEqual(world["anchors"].keys(), {s["tag"] for s in catalog})
        for shape in catalog:
            tag = shape["tag"]
            with self.subTest(tag=tag):
                left, top, w, h = shape["bounds"]
                country = np.zeros((h, w), dtype=bool)
                for path in raw[tag].removesuffix("Z").split("Z"):
                    fill(country, [tuple(map(int, p.split())) for p in path[1:].split("L")])
                self.assertEqual(country.sum(), shape["area_px"])
                self.assertTrue(land[top:top+h, left:left+w][country].all())
                x, y = world["anchors"][tag]
                self.assertEqual((x % 1, y % 1), (.5, .5))
                self.assertTrue(left < x < left + w and top < y < top + h)
                self.assertTrue(country[int(y) - top, int(x) - left])


if __name__ == "__main__":
    unittest.main()
