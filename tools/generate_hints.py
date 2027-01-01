"""Build the full offline hint catalogue from the standalone silhouette gallery."""
import argparse
import base64
import csv
import json
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

from capitals import read_capitals
from hints import assemble, COMPASS, DATA, NAMES
from owners import read_owners

DEFAULT = DATA.parent / "gallery-all"


def load_references(catalog, path):
    with path.open(encoding="utf-8-sig", newline="") as stream:
        rows = list(csv.DictReader(stream))
    refs = {r["tag"]: r for r in rows}
    tags = {s["tag"] for s in catalog}
    if len(refs) != len(rows) or tags != refs.keys() or len(tags) != len(catalog):
        raise ValueError(f"Check duplicate or missing tags in {path}: {tags ^ refs.keys()}")
    locations, sources, capitals, playable = {}, {}, {}, {}
    for shape in catalog:
        tag = shape["tag"]
        r = refs[tag]
        lat, lon = float(r["lat"]), float(r["lon"])
        pid = int(r["province"])
        if (pid not in shape["provinces"] or not -90 < lat < 90 or not -180 <= lon <= 180
                or r["kind"] not in ("city", "proxy") or not r["source"].startswith("https://")
                or not all(r[key].strip() for key in ["game_name", "ru", "en", "place"])
                or not shape["ru"].strip() or not shape["name"].strip()):
            raise ValueError(f"Invalid geographic reference or name for {tag}")
        locations[tag] = lat, lon
        sources[tag] = dict(place=r["place"], source=r["source"], kind=r["kind"])
        capitals[tag] = dict(capital_id=pid, capital_name=r["game_name"], name_en=shape["name"])
        details = NAMES["playable"].get(tag, {})
        playable[tag] = dict(ru=shape["ru"], capital_ru=r["ru"], capital_en=r["en"],
                             aliases=details.get("aliases", []))
    if len(set(locations.values())) != len(tags):
        raise ValueError("Check capitals with identical coordinates")
    return locations, sources, capitals, playable


def verify_game(root, catalog, capitals, report):
    owners, history = read_owners(root)
    game, audit = read_capitals(root, owners)
    if history != report["history"] or audit != report["capitals"]:
        raise ValueError("Local EU4 history differs from the gallery")
    for s in catalog:
        tag = s["tag"]
        if game[tag] != capitals[tag] or any(owners[pid] != tag for pid in s["provinces"]):
            raise ValueError(f"Local EU4 capital or ownership differs for {tag}")


def compact(value):
    return json.dumps(value, ensure_ascii=False, separators=(",", ":"), allow_nan=False)


def embed_proximity(html):
    marker = "<!--PROXIMITY-->"
    if html.count(marker) != 1:
        raise ValueError("Check proximity template marker")
    return html.replace(marker, Path(__file__).with_name("proximity.html").read_text("utf-8"))


def page_data(db, folder):
    """Keep JSON fully explicit. Embed 4 bytes per ordered pair in the viewer."""
    countries = []
    feedback = bytearray()
    for c in db["countries"]:
        item = {k: v for k, v in c.items() if k not in ("from_guesses", "provinces", "aliases", "svg")}
        svg = ElementTree.parse(folder / c["svg"]).getroot()
        item["box"] = svg.attrib["viewBox"]
        item["path"] = svg[0].attrib["d"]
        countries.append(item)
        for guess in db["countries"]:
            f = c["from_guesses"][guess["tag"]]
            if not 0 <= f["km"] <= 65535:
                raise ValueError(f"Distance outside the two-byte range: {guess['tag']} -> {c['tag']}")
            direction = 8 if f["direction"] is None else COMPASS.index(f["direction"])
            feedback.extend((f["km"] & 255, f["km"] >> 8, direction, f["proximity"]))
    return dict(countries=countries, sizes=db["rules"]["size_labels"], game=db["game"],
                proximity_range_km=db["rules"]["proximity_range_km"],
                matrix=base64.b64encode(feedback).decode("ascii"))


def build(folder, reference, eu4=None):
    catalog = json.loads((folder / "silhouettes.json").read_text("utf-8"))
    report = json.loads((folder / "report.json").read_text("utf-8"))
    if not report.get("catalog", {}).get("valid") or len(catalog) != report["history"]["countries"]:
        raise ValueError("Expected a complete --all-countries gallery")
    locations, sources, capitals, playable = load_references(catalog, reference)
    if eu4:
        verify_game(eu4, catalog, capitals, report)
    areas = {s["tag"]: s["area_px"] for s in catalog}
    names = {s["tag"]: s["ru"] for s in catalog}
    db, audit = assemble(catalog, capitals, areas, report["game"], report["history"]["date"],
                         locations, sources, playable, names)
    for c, s in zip(db["countries"], catalog, strict=True):
        c["continent"] = s["continent"]
    db["credits"] = ("GeoNames (CC BY 4.0), https://www.geonames.org/export/; "
                     "adapted place matches and other sources in data/locations-all.csv")
    db["rules"]["location_kinds"] = {"city": "city or site", "proxy": "approximate local reference"}
    audit.update(game=db["game"], date=db["date"], fallbacks=report["capitals"]["fallbacks"],
                 location_kinds=dict(Counter(r["kind"] for r in sources.values())),
                 proxy_tags=sorted(tag for tag, r in sources.items() if r["kind"] == "proxy"),
                 geonames=sum("geonames.org/" in r["source"] for r in sources.values()))
    template = Path(__file__).with_name("hints-all.html").read_text("utf-8")
    template = embed_proximity(template)
    if template.count("/*DATABASE*/{}") != 1:
        raise ValueError("Check template marker")
    payload = compact(page_data(db, folder)).replace("<", "\\u003c")
    html = template.replace("/*DATABASE*/{}", payload)
    (folder / "countries.json").write_text(compact(db) + "\n", encoding="utf-8")
    (folder / "hints-report.json").write_text(json.dumps(audit, ensure_ascii=False, indent=2)
                                               + "\n", encoding="utf-8")
    (folder / "hints.html").write_text(html, encoding="utf-8")
    print(f'{len(catalog)} countries, {audit["pairs"]} ordered pairs, {audit["location_kinds"]}')


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gallery", type=Path, default=DEFAULT)
    parser.add_argument("--eu4", type=Path, help="Also check the references against the EU4 installation")
    args = parser.parse_args()
    build(args.gallery, DATA / "locations-all.csv", args.eu4)
