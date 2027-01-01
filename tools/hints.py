"""Build game clues from capital positions on a single, flat Mercator map."""
import csv
import json
import math
import re
import unicodedata
from bisect import bisect_left
from collections import Counter
from functools import cache
from pathlib import Path

import numpy as np

DATA = Path(__file__).resolve().parents[1] / "data"
NAMES = json.loads((DATA / "names.json").read_text("utf-8"))
COUNTRIES = {tag: item["ru"] for tag, item in NAMES["playable"].items()}
RU = {**NAMES["neighbors_ru"], **COUNTRIES}
SIZE_LABELS = {
    "tiny": {"ru": "Очень маленький", "en": "Tiny"},
    "small": {"ru": "Маленький", "en": "Small"},
    "medium": {"ru": "Средний", "en": "Medium"},
    "large": {"ru": "Большой", "en": "Large"},
    "huge": {"ru": "Огромный", "en": "Huge"},
}
PERCENTILES = [10, 33, 67, 90]
EARTH_KM = 6371.0088
# One percentage point per 200 displayed km. The map itself does not wrap.
PROXIMITY_RANGE_KM = 20000
COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"]


def letters(name):
    text = "".join(c for c in unicodedata.normalize("NFC", name) if c.isalpha())
    return {"length": len(text), "initial": text[0].upper()}


def search_key(name):
    # Keep Cyrillic й distinct, but allow е for ё and plain Latin vowels.
    folded = name.casefold().replace("ё", "е")
    return "".join(c for char in folded
                   for c in (unicodedata.normalize("NFD", char)
                             if "LATIN" in unicodedata.name(char, "") else char)
                   if c.isalnum())


@cache
def mercator(lat, lon):
    """East, north in equatorial-scale kilometres, with Greenwich at x = 0."""
    if not (-90 < lat < 90 and -180 <= lon <= 180):
        raise ValueError(f"Outside the Mercator map: {lat}, {lon}")
    return EARTH_KM * math.radians(lon), EARTH_KM * math.asinh(math.tan(math.radians(lat)))


def distance_bearing(origin, target):
    """Straight line on the map, measured clockwise from north."""
    x0, y0 = mercator(*origin)
    x1, y1 = mercator(*target)
    # Do not wrap at the Pacific edges. Canada is to the left of China.
    east, north = x1 - x0, y1 - y0
    return math.hypot(east, north), math.degrees(math.atan2(east, north)) % 360


def proximity(km: int) -> int:
    """Score a miss using the displayed distance, rounding half points up."""
    if km >= PROXIMITY_RANGE_KM:
        return 0
    scaled = (PROXIMITY_RANGE_KM - km) * 100
    score = (scaled + PROXIMITY_RANGE_KM // 2) // PROXIMITY_RANGE_KM
    return max(1, min(99, score))


def feedback(guess, target, locations):
    if guess == target:
        return dict(km=0, direction=None, proximity=100)
    km, bearing = distance_bearing(locations[guess], locations[target])
    direction = COMPASS[int((bearing+22.5)//45) % 8] if km > 0 else None
    displayed_km = round(km)
    return dict(km=displayed_km, direction=direction, proximity=proximity(displayed_km))


def read_locations(capitals):
    locations, sources = {}, {}
    with (DATA / "locations.csv").open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            tag = row["tag"]
            lat, lon = float(row["lat"]), float(row["lon"])
            if (tag in locations or not (-90 < lat < 90 and -180 <= lon <= 180)
                    or capitals[tag]["capital_id"] != int(row["province"])):
                raise ValueError(f"Check geographic reference for {tag}")
            locations[tag] = (lat, lon)
            sources[tag] = dict(place=row["place"], source=row["source"])
    return locations, sources


def map_shortlists(root, capitals, targets, locations):
    """Screen the full roster for gaps in geographic coverage near each target."""
    text = (root / "map" / "positions.txt").read_text("latin1")
    pairs = re.findall(r"(\d+)\s*=\s*\{\s*position\s*=\s*\{\s*([\d.]+)\s+([\d.]+)",
                       re.sub(r"#[^\n]*", "", text))
    pos = {int(pid): (float(x), float(y)) for pid, x, y in pairs}
    points = {tag: pos[c["capital_id"]] for tag, c in capitals.items()}
    shortlist = {}
    for tag in targets:
        others = (t for t in points if t != tag)
        closest = sorted(others, key=lambda t: math.dist(points[tag], points[t]))[:8]
        missing = set(closest + [tag]) - locations.keys()
        if missing:
            raise ValueError(f"Missing nearby coordinates for {tag}: {sorted(missing)}")
        shortlist[tag] = closest
    return shortlist


def nearest(tag, locations):
    # Rank all geocoded capitals, including those outside the map shortlist.
    distances = sorted((distance_bearing(locations[tag], point)[0], other)
                       for other, point in locations.items() if other != tag)
    return [dict(tag=other, km=round(km)) for km, other in distances[:2]]


def make_database(root, catalog, capitals, areas, version, date):
    locations, sources = read_locations(capitals)
    shortlists = map_shortlists(root, capitals, [*COUNTRIES, "MLC"], locations)
    return assemble(catalog, capitals, areas, version, date, locations, sources,
                    NAMES["playable"], RU, shortlists=shortlists)


def assemble(catalog, capitals, areas, version, date, locations, sources,
             playable, names_ru, *, shortlists=None):
    """Share the six-attempt game's rules across both catalogues."""
    cutoffs = np.percentile(list(areas.values()), PERCENTILES, method="nearest").tolist()
    sizes = {tag: list(SIZE_LABELS)[bisect_left(cutoffs, area)] for tag, area in areas.items()}
    records, spellings = [], {}
    for shape in catalog:
        tag = shape["tag"]
        details = playable[tag]
        country = capitals[tag]
        pid = country["capital_id"]
        if pid not in shape["provinces"] or areas[tag] != shape["area_px"]:
            raise ValueError(f"Ownership / area mismatch for {tag}")
        names = dict(ru=details["ru"], en=country["name_en"])
        for alias in [tag, *names.values(), *details["aliases"]]:
            key = search_key(alias)
            forms = spellings.setdefault(key, {})
            if not key or forms.setdefault(alias, tag) != tag:
                raise ValueError(f"Ambiguous search alias: {alias}")
        lat, lon = locations[tag]
        capital = dict(province_id=pid, game_name=country["capital_name"],
                       names=dict(ru=details["capital_ru"], en=details["capital_en"]),
                       lat=lat, lon=lon, **sources[tag])
        neighbors = nearest(tag, locations)
        for neighbor in neighbors:
            other = neighbor["tag"]
            neighbor["names"] = dict(ru=names_ru[other], en=capitals[other]["name_en"])
        records.append(dict(
            tag=tag, names=names, aliases=details["aliases"], capital=capital,
            svg=shape["svg"], provinces=shape["provinces"], area_px=areas[tag],
            size=sizes[tag], letters={lang: letters(name) for lang, name in names.items()},
            neighbors=neighbors,
            from_guesses={guess: feedback(guess, tag, locations) for guess in playable},
        ))
    # A tag can also be another state's name. Never let insertion order decide.
    search, conflicts = {}, {}
    for key, forms in spellings.items():
        if len(set(forms.values())) == 1:
            search[key] = next(iter(forms.values()))
        else:
            conflicts[key] = forms
    rules = dict(size_labels=SIZE_LABELS, size_max_px=cutoffs, percentiles=PERCENTILES,
                 proximity_range_km=PROXIMITY_RANGE_KM, earth_radius_km=EARTH_KM,
                 distance_method="mercator", central_meridian_deg=0, wrap_longitude=False,
                 distance_units="km at equatorial scale",
                 neighbor_method="nearest capitals by straight-line distance on the same map")
    audit = dict(countries=len(records), search_keys=len(search),
                 pairs=sum(len(c["from_guesses"]) for c in records),
                 area_population=len(areas), size_counts=dict(Counter(sizes.values())),
                 map_capitals=len(capitals), geocoded_capitals=len(locations),
                 closest_on_map=shortlists, rules=rules,
                 reference_check=dict(adal_to_malacca=feedback("ADA", "MLC", locations),
                                      malacca_size=sizes["MLC"],
                                      malacca_neighbors=nearest("MLC", locations)))
    db = dict(date=date, game=version, rules=rules, countries=records,
              search_index=search, credits="GeoNames (CC BY 4.0), see data/locations.csv")
    if conflicts:
        db["ambiguous_keys"] = audit["ambiguous_keys"] = conflicts
    if shortlists is None:
        del audit["closest_on_map"]
    return db, audit
