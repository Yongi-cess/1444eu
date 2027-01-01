"""Build the 1444 gallery from the supplied province map and local EU4 history."""
import argparse
import json
import os
import re
from collections import Counter, defaultdict
from html import escape
from pathlib import Path

from PIL import Image
import numpy as np

from contours import capital_land, contours
from owners import read_owners
from capitals import read_capitals
from hints import COUNTRIES, RU, make_database
from build_game import render_game
from generate_hints import embed_proximity

PROJECT = Path(__file__).resolve().parents[1]
EU4 = Path(os.environ.get("EU4_DIR", r"C:\Program Files (x86)\Steam\steamapps\common\Europa Universalis IV"))
# Opt-in comparison only. The regular gallery uses complete territories.
COMPARISON_TAGS = {"POR", "CAS", "GEN"}
CONTINENTS = {"europe", "asia", "africa", "north_america", "south_america", "oceania"}


def read_map(root, bitmap):
    directory = root / "map"
    config = re.sub(r"#[^\n]*", "", (directory / "default.map").read_text("latin1"))
    def integer(key):
        return int(re.search(rf"(?m)^\s*{key}\s*=\s*(\d+)", config)[1])

    water = set()
    for key in ("sea_starts", "lakes"):
        block = re.search(rf"\b{key}\s*=\s*\{{([^}}]*)\}}", config)[1]
        water.update(map(int, re.findall(r"\d+", block)))

    # RGB is only an index. No source colours are exported.
    mapping = defaultdict(list)
    lines = (directory / "definition.csv").read_text("latin1").splitlines()
    for line in lines[1:]:
        if not line.strip():
            continue
        pid, r, g, b = map(int, line.split(";")[:4])
        mapping[r << 16 | g << 8 | b].append(pid)
    table = np.zeros(1 << 24, dtype=np.uint16)
    for key, ids in mapping.items():
        if len(ids) == 1:
            table[key] = ids[0]
    with Image.open(bitmap) as image:
        if image.mode != "RGB" or image.size != (integer("width"), integer("height")):
            raise ValueError(f"Expected RGB map matching default.map, got {image.mode} {image.size}")
        pixels = np.asarray(image)
        keys = pixels[:, :, 0].astype(np.uint32)
        for channel in (1, 2):
            keys <<= 8
            keys |= pixels[:, :, channel]
        provinces = table[keys]
        unresolved = keys[provinces == 0]
        used = set(map(int, np.unique(unresolved)))
        audit = {
            "width": image.width, "height": image.height,
            "unresolved_pixels": int(unresolved.size),
            "unknown_color_count": len(used - mapping.keys()),
            "ambiguous_ids_on_map": [mapping[k] for k in sorted(used) if k in mapping],
            "unused_duplicate_ids": [v for k, v in mapping.items() if len(v)>1 and k not in used],
        }
    return provinces, water, audit


def country_bounds(country_map, count):
    """Find all bounding boxes at once instead of scanning the whole map per tag."""
    y, x = np.nonzero(country_map)
    codes = country_map[y, x]

    def limits(coords, size):
        lo = np.full(count + 1, size, dtype=np.intp)
        hi = np.full(count + 1, -1, dtype=np.intp)
        np.minimum.at(lo, codes, coords)
        np.maximum.at(hi, codes, coords)
        return lo.tolist(), (hi + 1).tolist()

    left, right = limits(x, country_map.shape[1])
    top, bottom = limits(y, country_map.shape[0])
    return list(zip(left, top, right, bottom))


def shape(tag, country_map, code, provinces, output, bounds, capital=None):
    left, top, right, bottom = bounds
    if right <= left or bottom <= top:
        raise ValueError(f"No pixels for {tag}")
    mask = country_map[top:bottom, left:right] == code
    labels = provinces[top:bottom, left:right]
    if capital is not None:
        mask = capital_land(mask, labels, capital)
    ids = np.unique(labels[mask]).tolist()
    if capital is not None:
        yy, xx = np.where(mask)
        left += int(xx.min())
        top += int(yy.min())
        mask = mask[yy.min():yy.max()+1, xx.min():xx.max()+1]
    h, w = mask.shape
    path, raw, parts, holes = contours(mask)
    if not parts or any(outline.count("Z") != parts + holes for outline in (path, raw)):
        raise ValueError(f"Missing or incomplete outline for {tag}")
    folder = "silhouettes/main" if capital is not None else "silhouettes"
    # Three-letter tags can be reserved Windows device names even with an extension.
    filename = "_" + tag if tag in {"AUX", "CON", "NUL", "PRN"} else tag
    meta = dict(provinces=ids, area_px=int(mask.sum()),
                bounds=[left, top, w, h], parts=parts, holes=holes,
                svg=f"{folder}/{filename}.svg")
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}">'
           f'<path fill="currentColor" fill-rule="evenodd" d="{path}"/></svg>\n')
    (output / meta["svg"]).write_text(svg, encoding="utf-8")
    return meta, dict(count=len(ids), w=w, h=h, path=path, raw=raw)


def save_json(file, value):
    file.write_text(json.dumps(value, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")


def gallery_labels(root, capitals):
    """Countries are grouped by their starting capital, including overseas empires."""
    data = PROJECT / "data" / "gallery-ru.json"
    names = json.loads(data.read_text("utf-8-sig")) if data.exists() else {}
    names.update(RU)
    continents = {}
    source = root / "map" / "continent.txt"
    if source.exists():
        text = re.sub(r"#[^\n]*", "", source.read_text("latin1"))
        for key, block in re.findall(r"(\w+)\s*=\s*\{([^{}]*)\}", text):
            if key in CONTINENTS:
                for pid in map(int, re.findall(r"\d+", block)):
                    continents[pid] = key
    return {
        tag: dict(tag=tag, name=country["name_en"], ru=names.get(tag, ""),
                  continent=continents.get(country["capital_id"], ""))
        for tag, country in capitals.items()
    }


def catalog_audit(catalog, owners, counts):
    """Compare the exported province lists and pixel areas with the input history."""
    tags = Counter(row["tag"] for row in catalog)
    expected = set(owners.values())
    provinces = Counter(pid for row in catalog for pid in row["provinces"])
    owned_area = int(counts[list(owners)].sum())
    total_area = sum(row["area_px"] for row in catalog)
    errors = dict(
        missing_tags=sorted(expected - tags.keys()),
        extra_tags=sorted(tags.keys() - expected),
        duplicate_tags=sorted(tag for tag, n in tags.items() if n > 1),
        missing_provinces=sorted(owners.keys() - provinces.keys()),
        extra_provinces=sorted(provinces.keys() - owners.keys()),
        duplicate_provinces=sorted(pid for pid, n in provinces.items() if n > 1),
        wrong_owner=sorted(pid for row in catalog for pid in row["provinces"]
                           if owners.get(pid) != row["tag"]),
    )
    return dict(
        valid=not any(errors.values()) and total_area == owned_area,
        countries=len(catalog), provinces=len(provinces),
        owned_area_px=owned_area, area_px=total_area,
        area_difference_px=total_area - owned_area,
        single_province_countries=sum(len(row["provinces"]) == 1 for row in catalog),
        multipart_countries=sum(row["parts"] > 1 for row in catalog),
        parts=sum(row["parts"] for row in catalog), holes=sum(row["holes"] for row in catalog),
        by_continent=dict(sorted(Counter(row["continent"] for row in catalog).items())),
        russian_names=sum(bool(row["ru"]) for row in catalog), **errors,
    )


def build(root, bitmap, output, compare=False, *, all_countries=False):
    if output.resolve().is_relative_to(root.resolve()):
        raise ValueError("Choose an output directory outside the EU4 installation")
    if all_countries:
        if compare:
            raise ValueError("Territory comparison is only available for the prototype")
        if output.resolve() == PROJECT.resolve() or (output / "game.html").exists():
            raise ValueError("Choose a separate output directory for the full gallery")
        template = Path(__file__).with_name("gallery-all.html").read_text("utf-8")
        if template.count("/*COUNTRIES*/[]") != 1:
            raise ValueError("Expected one country data placeholder in gallery-all.html")
    owners, history = read_owners(root)
    capitals, capital_audit = read_capitals(root, owners)
    provinces, water, audit = read_map(root, bitmap)
    counts = np.bincount(provinces.ravel(), minlength=65536)
    audit["owned_without_pixels"] = [pid for pid in owners if not counts[pid]]
    audit["water_with_owner"] = sorted(water.intersection(owners))
    version = json.loads((root / "launcher-settings.json").read_text("utf-8-sig"))["version"]
    report = dict(game=version, history=history, map=audit, capitals=capital_audit)
    output.mkdir(exist_ok=True, parents=True)
    save_json(output / "report.json", report)
    if (not owners or history["issues"] or capital_audit["issues"] or audit["unresolved_pixels"] or
            audit["owned_without_pixels"] or audit["water_with_owner"]):
        raise ValueError("Inconsistent source data. See report.json for details.")

    by_tag = defaultdict(list)
    for pid, tag in owners.items():
        if pid not in water:
            by_tag[tag].append(pid)
    if all_countries:
        labels = gallery_labels(root, capitals)
        tags = sorted(by_tag, key=lambda tag: (labels[tag]["name"].casefold(), tag))
    else:
        tags = list(COUNTRIES)
    table = np.zeros(len(counts), dtype=np.uint16)
    for code, tag in enumerate(tags, 1):
        table[by_tag[tag]] = code
    country_map = table[provinces]
    boxes = country_bounds(country_map, len(tags))
    catalog, gallery = [], []
    (output / "silhouettes").mkdir(exist_ok=True)
    if compare:
        (output / "silhouettes" / "main").mkdir(exist_ok=True)
    for code, tag in enumerate(tags, 1):
        meta, item = shape(tag, country_map, code, provinces, output, boxes[code])
        if meta["area_px"] != counts[by_tag[tag]].sum():
            raise ValueError(f"Area mismatch: {tag}")
        if all_countries:
            info = labels[tag]
            catalog.append(dict(**info, **meta))
            gallery.append(dict(**info, **item, area=meta["area_px"], parts=meta["parts"],
                                holes=meta["holes"]))
            continue
        w, h = meta["bounds"][2:]
        if compare and tag in COMPARISON_TAGS:
            meta["main"], item["main"] = shape(tag, country_map, code, provinces,
                                                output, boxes[code], capitals[tag]["capital_id"])
        catalog.append(dict(tag=tag, name=COUNTRIES[tag], **meta))
        gallery.append(dict(name=COUNTRIES[tag], **item))
        print(f'{tag}: {len(by_tag[tag])} provinces, {meta["area_px"]} px, '
              f'{meta["parts"]} parts, {meta["holes"]} holes, {w}x{h}')
    if all_countries:
        summary = report["catalog"] = catalog_audit(catalog, owners, counts)
        save_json(output / "report.json", report)
        if not summary["valid"]:
            raise ValueError("Incomplete country coverage. See report.json for details.")
        save_json(output / "silhouettes.json", catalog)
        payload = json.dumps(gallery, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
        page = template.replace("{{VERSION}}", escape(version)).replace("/*COUNTRIES*/[]", payload)
        (output / "index.html").write_text(page, encoding="utf-8")
        print(f'{len(catalog)} countries, {len(owners)} provinces, {summary["area_px"]} owned pixels')
        return

    areas = {tag: int(counts[ids].sum()) for tag, ids in by_tag.items()}
    database, report["hints"] = make_database(root, catalog, capitals, areas, version, history["date"])
    save_json(output / "silhouettes.json", catalog)
    save_json(output / "countries.json", database)
    save_json(output / "report.json", report)
    hints = Path(__file__).with_name("hints.html").read_text("utf-8")
    hints = embed_proximity(hints)
    data = json.dumps(database, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c")
    icons = {row["tag"]: {k: item[k] for k in ("w", "h", "path")}
             for row, item in zip(catalog, gallery, strict=True)}
    hints = hints.replace("/*DATABASE*/{}", data).replace("/*SHAPES*/{}", json.dumps(icons))
    (output / "hints.html").write_text(hints, encoding="utf-8")
    # Never overwrite the full game when regenerating the ten-country example.
    filename = "game-10.html" if output.resolve() == PROJECT else "game.html"
    (output / filename).write_text(render_game(database, icons), encoding="utf-8")
    shell = Path(__file__).with_name("gallery.html").read_text("utf-8")
    payload = json.dumps(gallery, ensure_ascii=False, separators=(",", ":"))
    page = shell.replace("/*COUNTRIES*/[]", payload).replace("{{VERSION}}", version)
    (output / "index.html").write_text(page, encoding="utf-8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--eu4", type=Path, default=EU4)
    parser.add_argument("--bmp", type=Path, help="Defaults to map/provinces.bmp in EU4")
    parser.add_argument("--out", type=Path, help="Override the default output directory")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--compare-territories", action="store_true", help="Enable experimental mainland views")
    mode.add_argument("--all-countries", action="store_true",
                      help="Build a separate offline gallery of all owners in gallery-all/")
    args = parser.parse_args()
    output = args.out or (PROJECT / "gallery-all" if args.all_countries else PROJECT)
    build(args.eu4, args.bmp or args.eu4 / "map" / "provinces.bmp", output,
          args.compare_territories, all_countries=args.all_countries)
