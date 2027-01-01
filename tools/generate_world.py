"""Trace the world coastline and locate each capital on the gallery's EU4 map."""
import argparse
import json
from pathlib import Path

import numpy as np

from contours import number, pairs, rings, simplify, spans, xy
from generate import EU4, country_bounds, read_map
from generate_hints import DEFAULT, compact


def compact_ring(points):
    """Keep the origin absolute and encode short coastline segments as deltas."""
    commands = ["M" + xy(points[0])]
    for (x, y), (u, v) in zip(points, points[1:]):
        if x == u:
            commands.append("v" + number(v - y))
        elif y == v:
            commands.append("h" + number(u - x))
        else:
            commands.append("l" + xy((u - x, v - y)))
    return "".join(commands) + "Z"


def coastline(land):
    """Keep islands and lake boundaries, verifying every pixel centre by even-odd fill."""
    check = np.zeros_like(land)
    paths = []
    for ring in rings(land):
        midpoints = [((x + u) / 2, (y + v) / 2) for (x, y), (u, v) in pairs(ring)]
        points = simplify(midpoints, .34)
        paths.append(compact_ring(points))
        for y, xs in spans(points).items():
            for left, right in zip(xs[::2], xs[1::2], strict=True):
                check[y, left:right] ^= True
    if not np.array_equal(check, land):
        raise ValueError("Coastline differs from the source land/water mask")
    return "".join(paths)


def interior_pixel(mask):
    """Peel away border pixels and break ties by proximity to the province centre."""
    centre = np.argwhere(mask).mean(axis=0)
    depth = 0
    while True:
        inner = (mask[1:-1, 1:-1] & mask[1:-1, :-2] & mask[1:-1, 2:]
                 & mask[:-2, 1:-1] & mask[2:, 1:-1])
        if not inner.any():
            break
        mask = inner
        depth += 1
    pixels = np.argwhere(mask) + depth
    y, x = pixels[np.sum((pixels - centre)**2, axis=1).argmin()].tolist()
    return x + .5, y + .5


def capital_anchors(provinces, water, catalog, countries):
    info = {c["tag"]: c for c in countries}
    if (len(info) != len(countries) or len(info) != len(catalog)
            or info.keys() != {s["tag"] for s in catalog}):
        raise ValueError("Country tags differ between the gallery and hint database")
    counts = np.bincount(provinces.ravel(), minlength=65536)
    owners = np.zeros(len(counts), dtype=np.uint16)
    for code, shape in enumerate(catalog, 1):
        tag, ids = shape["tag"], shape["provinces"]
        if (ids != info[tag]["provinces"] or len(ids) != len(set(ids)) or water.intersection(ids)
                or owners[ids].any() or not counts[ids].all()
                or counts[ids].sum() != shape["area_px"] or shape["area_px"] != info[tag]["area_px"]):
            raise ValueError(f"Check province ownership and area for {tag}")
        owners[ids] = code

    boxes = country_bounds(owners[provinces], len(catalog))
    anchors = {}
    for code, shape in enumerate(catalog, 1):
        tag = shape["tag"]
        left, top, right, bottom = boxes[code]
        if shape["bounds"] != [left, top, right - left, bottom - top]:
            raise ValueError(f"Map bounds differ from the gallery for {tag}")
        capital = info[tag]["capital"]["province_id"]
        if capital not in shape["provinces"]:
            raise ValueError(f"Capital province {capital} does not belong to {tag}")
        x, y = interior_pixel(provinces[top:bottom, left:right] == capital)
        anchors[tag] = [left + x, top + y]
    return anchors


def build(root, bitmap, gallery):
    output = gallery / "world.json"
    if output.resolve().is_relative_to(root.resolve()):
        raise ValueError("Choose a gallery outside the EU4 installation")
    catalog = json.loads((gallery / "silhouettes.json").read_text("utf-8"))
    countries = json.loads((gallery / "countries.json").read_text("utf-8"))["countries"]
    provinces, water, audit = read_map(root, bitmap)
    if audit["unresolved_pixels"] or not water:
        raise ValueError("Check province colours and water IDs in the EU4 map")
    anchors = capital_anchors(provinces, water, catalog, countries)
    # Include wilderness and uncolonised provinces regardless of ownership.
    land = ~np.isin(provinces, list(water))
    height, width = land.shape
    path = coastline(land)
    world = dict(width=width, height=height, land=path, anchors=anchors)
    output.write_text(compact(world) + "\n", encoding="utf-8")
    print(f"{output}: {width}x{height}, {land.sum()} land pixels, "
          f"{path.count('Z')} rings, {len(anchors)} capitals")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--eu4", type=Path, default=EU4)
    parser.add_argument("--bmp", type=Path, help="Defaults to map/provinces.bmp in EU4")
    parser.add_argument("--gallery", type=Path, default=DEFAULT)
    args = parser.parse_args()
    build(args.eu4, args.bmp or args.eu4 / "map" / "provinces.bmp", args.gallery)
