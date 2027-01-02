"""Bundle the complete, previously generated offline catalogue as a playable HTML file."""
import argparse
import json
import re
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

from generate_hints import DEFAULT, compact, embed_proximity, page_data
from hints import PROXIMITY_RANGE_KM

TOOLS = Path(__file__).resolve().parent


def render_game(database, shapes):
    """The prototype and full game share the same interface and round logic."""
    html = (TOOLS / "game.html").read_text("utf-8")
    html = embed_proximity(html)
    # The unbuilt template redirects to the game when opened directly.
    html = re.sub(r"/\*PREVIEW\*/.*?/\*END_PREVIEW\*/", "", html, flags=re.DOTALL)
    for marker, filename in (("/*STYLE*/", "game.css"), ("/*RULES*/", "round.js"),
                             ("/*DAILY*/", "daily.js"), ("/*STATS*/", "stats.js"),
                             ("/*STORAGE*/", "storage.js"),
                             ("/*WORLD*/", "world.js"), ("/*WORLD_STYLE*/", "world.css"),
                             ("/*INTERFACE*/", "game.js")):
        if html.count(marker) != 1:
            raise ValueError(f"Check game template marker {marker}")
        html = html.replace(marker, (TOOLS / filename).read_text("utf-8"))
    for marker, value in (("/*DATABASE*/{}", database), ("/*SHAPES*/{}", shapes)):
        if html.count(marker) != 1:
            raise ValueError(f"Check game template marker {marker}")
        html = html.replace(marker, compact(value).replace("<", "\\u003c"))
    return html


def package_site(output):
    """Include only the generated page, even if dist/ also contains user files."""
    index = output.parent / "dist" / "index.html"
    archive = output.parent / "1444-site.zip"
    index.parent.mkdir(exist_ok=True)
    index.write_bytes(output.read_bytes())
    with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=9) as bundle:
        bundle.write(index, arcname="index.html")
    print(f"Static site: {index}\nUpload archive: {archive}")


def world_data(folder, report, db, shapes):
    """Reposition the existing silhouette paths on the original province grid."""
    file = folder / "world.json"
    if not file.is_file():
        raise ValueError("Build the world layer with tools/generate_world.py first")
    world = json.loads(file.read_text("utf-8"))
    catalog = json.loads((folder / "silhouettes.json").read_text("utf-8"))
    by_tag = {row["tag"]: row for row in catalog}
    w, h = world["width"], world["height"]
    if (w != report["map"]["width"] or h != report["map"]["height"] or not world["land"]
            or len(catalog) != len(shapes) or by_tag.keys() != shapes.keys()
            or world["anchors"].keys() != shapes.keys()):
        raise ValueError("World layer and silhouette catalogue do not match")
    positions = {}
    for country in db["countries"]:
        tag = country["tag"]
        row, shape = by_tag[tag], shapes[tag]
        x, y, sw, sh = row["bounds"]
        ax, ay = world["anchors"][tag]
        if (sw != shape["w"] or sh != shape["h"] or row["provinces"] != country["provinces"]
                or not (0 <= x <= ax < x + sw <= w and 0 <= y <= ay < y + sh <= h)):
            raise ValueError(f"Check map position for {tag}")
        positions[tag] = [x, y, ax, ay]
    return dict(width=w, height=h, land=world["land"], positions=positions)


def build(folder, output, *, site=False):
    db = json.loads((folder / "countries.json").read_text("utf-8"))
    report = json.loads((folder / "report.json").read_text("utf-8"))
    n = len(db["countries"])
    tags = {c["tag"] for c in db["countries"]}
    if (db["rules"].get("distance_method") != "mercator"
            or db["rules"].get("wrap_longitude") is not False
            or db["rules"].get("proximity_range_km") != PROXIMITY_RANGE_KM):
        raise ValueError("Rebuild map feedback with tools/generate_hints.py before building the game")
    if (not report["catalog"]["valid"] or n != report["history"]["countries"] or len(tags) != n
            or db["game"] != report["game"] or db["date"] != report["history"]["date"]
            or any(c["from_guesses"].keys() != tags for c in db["countries"])):
        raise ValueError("Rebuild the complete gallery and matching hint database first")

    # Preserve the row and column order of the hint viewer's 4-byte feedback matrix.
    packed = page_data(db, folder)
    game = {key: db[key] for key in ("date", "game", "rules", "credits", "search_index", "ambiguous_keys")}
    game["credits"] = game["credits"].removesuffix(" in data/locations-all.csv")
    game.update(matrix=packed["matrix"], countries=[])
    shapes = {}
    for c in packed["countries"]:
        x, y, w, h = map(int, c["box"].split())
        if x or y or min(w, h) <= 0 or not c["path"] or len(c["neighbors"]) != 2:
            raise ValueError(f'Check silhouette or hints for {c["tag"]}')
        shapes[c["tag"]] = dict(w=w, h=h, path=c["path"])
        item = {key: c[key] for key in ("tag", "names", "size", "letters", "neighbors")}
        item["capital"] = {key: c["capital"][key] for key in ("names", "kind")}
        game["countries"].append(item)

    game["world"] = world_data(folder, report, db, shapes)
    output.parent.mkdir(exist_ok=True, parents=True)
    output.write_text(render_game(game, shapes), encoding="utf-8", newline="\n")
    print(f"{output}: {n} countries, {len(shapes)} silhouettes, {n*n} ordered pairs")
    if site:
        package_site(output)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gallery", type=Path, default=DEFAULT)
    parser.add_argument("--out", type=Path, default=TOOLS.parent / "game.html")
    parser.add_argument("--site", action="store_true",
                        help="Also write dist/index.html and 1444-site.zip alongside the output game")
    args = parser.parse_args()
    build(args.gallery, args.out, site=args.site)
