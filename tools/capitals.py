"""Join registered country tags, capital provinces, cities and English names."""
from collections import defaultdict
from pathlib import Path
import re

if __package__:
    from .owners import DATE, START_DATE, TOKEN
else:
    from owners import DATE, START_DATE, TOKEN


_START = (START_DATE.year, START_DATE.month, START_DATE.day)
_LOCALISATION = re.compile(
    r'^[ \t]*([A-Z0-9]{3}|PROV[0-9]+)\s*:\d*\s*"([^"\r\n]+)"', re.MULTILINE)
_REGISTERED = re.compile(r'^\s*([A-Z0-9]{3})\s*=', re.MULTILINE)


def _capital_at_start(source: str) -> str | None:
    """Resolve the same dated capital field in country and province histories."""
    depth = 0
    latest = (-1, 0, 0)
    block = value = None
    key = previous = ""
    for token in TOKEN.findall(source):
        if token.startswith("#"):
            continue
        if token == "{":
            if depth == 0:
                date = DATE.fullmatch(key) if previous == "=" else None
                block = tuple(map(int, date.groups())) if date else None
            depth += 1
        elif token == "}":
            depth -= 1
        elif previous == "=" and key == "capital" and depth <= 1:
            when = block if depth else (0, 0, 0)
            if when and latest <= when <= _START:
                latest = when
                value = token.strip('"').strip()
        key, previous = previous, token
    return value


def _read_capital(path):
    data = path.read_bytes()
    text = (data.decode("utf-8-sig") if data.startswith(b"\xef\xbb\xbf")
            else data.decode("cp1252", errors="replace"))
    return _capital_at_start(text)


def _index(directory, prefix):
    files = defaultdict(list)
    for path in sorted(directory.glob("*.txt")):
        match = re.match(prefix, path.stem)
        if match:
            files[match[0]].append(path)
    return files


def read_capitals(root: Path, owners: dict[int, str]) -> tuple[dict[str, dict], dict]:
    """Return records keyed by owner tag, plus errors and documented fallbacks.

    A missing city name is never silently inferred from a province name.
    If the designated capital is foreign, only a one-province country has
    an unambiguous alternative. All substitutions are recorded in fallbacks.
    """
    owned = defaultdict(list)
    for pid, tag in owners.items():
        owned[tag].append(pid)
    registered = set()
    for path in (root / "common" / "country_tags").glob("*.txt"):
        registered.update(_REGISTERED.findall(path.read_text(encoding="latin1")))
    names = {}
    for path in sorted((root / "localisation").glob("*_l_english.yml")):
        names.update(_LOCALISATION.findall(path.read_text("utf-8-sig", errors="replace")))
    countries = _index(root / "history" / "countries", r"[A-Z0-9]{3}")
    provinces = _index(root / "history" / "provinces", r"\d+")
    issues, fallbacks, records = [], [], {}
    for tag in sorted(owned):
        if tag not in registered or tag not in names or len(countries[tag]) != 1:
            issues.append(dict(tag=tag, error="incomplete country data",
                               registered=tag in registered, localized=tag in names,
                               history_files=len(countries[tag])))
            continue
        value = _read_capital(countries[tag][0])
        if not value or not value.isdecimal():
            issues.append(dict(tag=tag, error="invalid capital", value=value))
            continue
        pid = int(value)
        if owners.get(pid) != tag:
            if len(owned[tag]) != 1:
                issues.append(dict(tag=tag, error="capital not owned", capital_id=pid))
                continue
            fallbacks.append(dict(tag=tag, reason="capital not owned", declared_id=pid,
                                  source="sole owned province", capital_id=owned[tag][0]))
            pid = owned[tag][0]
        paths = provinces[str(pid)]
        if len(paths) != 1:
            issues.append(dict(tag=tag, error="invalid province history count",
                               capital_id=pid, history_files=len(paths)))
            continue
        city = _read_capital(paths[0])
        if not city:
            city = names.get(f"PROV{pid}")
            if not city:
                issues.append(dict(tag=tag, error="missing city and province name",
                                   capital_id=pid))
                continue
            fallbacks.append(dict(tag=tag, reason="missing capital city", capital_id=pid,
                                  source="localized province name", label=city))
        records[tag] = dict(capital_id=pid, capital_name=city, name_en=names[tag])
    return records, dict(date=START_DATE.isoformat(), countries=len(records),
                         registered=len(registered.intersection(owned)),
                         issues=issues, fallbacks=fallbacks)
