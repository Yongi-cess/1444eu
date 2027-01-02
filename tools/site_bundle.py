"""Build and validate the public files without including arbitrary contents of dist/."""
from io import BytesIO
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile

ASSETS = Path(__file__).resolve().parents[1] / "site"
PUBLIC = ("robots.txt", "sitemap.xml", "preview.png")


def sources(game):
    return {"index.html": game, **{name: ASSETS / name for name in PUBLIC}}


def package_site(game):
    directory = game.parent / "dist"
    archive = game.parent / "1444-site.zip"
    directory.mkdir(exist_ok=True)
    with ZipFile(archive, "w", compression=ZIP_DEFLATED, compresslevel=9) as bundle:
        for name, source in sources(game).items():
            contents = source.read_bytes()
            (directory / name).write_bytes(contents)
            bundle.writestr(name, contents)
    print(f"Static site: {directory}\nUpload archive: {archive}")


def checked_archive(game):
    expected = sources(game)
    payload = (game.parent / "1444-site.zip").read_bytes()
    with ZipFile(BytesIO(payload)) as bundle:
        if sorted(bundle.namelist()) != sorted(expected):
            raise ValueError("Unexpected release contents. Run tools/build_game.py --site.")
        for name, source in expected.items():
            data = source.read_bytes()
            if not data or bundle.read(name) != data or (game.parent / "dist" / name).read_bytes() != data:
                raise ValueError(f"Inconsistent {name}. Run tools/build_game.py --site.")
    return payload
