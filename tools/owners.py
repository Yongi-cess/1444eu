"""Province owners in the unmodded EU4 start of 11 November 1444."""

import re
from collections import Counter, defaultdict
from datetime import date
from pathlib import Path

START_DATE = date(1444, 11, 11)

# Keep quoted strings atomic. A '#' or brace in a name is not syntax.
TOKEN = re.compile(r'#[^\r\n]*|"(?:\\.|[^"\\])*"|[{}=]|[^\s{}="#]+|"')
DATE = re.compile(r"(\d+)\.(\d+)\.(\d+)")


def _owner_at_start(source: str) -> str | None:
    """Apply the latest applicable ownership event, breaking ties by file order."""
    depth = 0
    block_date = None
    best_date = date.min
    owner = None
    key = previous = ""
    for token in TOKEN.findall(source):
        if token.startswith("#"):
            continue
        if token == '"':
            raise ValueError("unterminated quoted string")
        if token == "{":
            if depth == 0:
                match = DATE.fullmatch(key) if previous == "=" else None
                block_date = date(*map(int, match.groups())) if match else None
            depth += 1
        elif token == "}":
            depth -= 1
            if depth < 0:
                raise ValueError("unexpected closing brace")
        elif key.lower() == "owner" and previous == "=":
            # Only root assignments and direct children of dated blocks count.
            when = date.min if depth == 0 else block_date if depth == 1 else None
            if when and best_date <= when <= START_DATE:
                tag = token.strip('"').upper()
                if tag == "---":
                    owner = None
                elif re.fullmatch(r"[A-Z0-9]{3}", tag):
                    owner = tag
                else:
                    raise ValueError(f"unrecognized owner {token!r}")
                best_date = when
        key, previous = previous, token
    if depth:
        raise ValueError("unclosed block")
    return owner


def read_owners(root: Path) -> tuple[dict[int, str], dict]:
    """Return owned province IDs and a serializable audit of the history files.

    The vanilla filenames start with the province ID. Never pick an arbitrary
    winner if there are duplicate IDs. Report and skip ambiguous inputs.
    """
    directory = root / "history" / "provinces"
    files = sorted(directory.glob("*.txt"))
    if not files:
        raise FileNotFoundError(f"No province history files in {directory}")

    by_id = defaultdict(list)
    issues = []
    for file in files:
        match = re.match(r"(\d+)", file.stem)
        if match:
            by_id[int(match[1])].append(file)
        else:
            issues.append({"file": file.name, "error": "missing province ID"})

    owners = {}
    unowned = 0
    for province, paths in sorted(by_id.items()):
        if len(paths) > 1:
            issues.append({"id": province, "error": "duplicate province ID",
                           "files": [p.name for p in paths]})
            continue
        file = paths[0]
        # Clausewitz script keys and tags are ASCII. Preserve all legacy bytes.
        source = file.read_bytes().removeprefix(b"\xef\xbb\xbf").decode("latin-1")
        try:
            owner = _owner_at_start(source)
        except ValueError as exc:
            issues.append({"id": province, "file": file.name, "error": str(exc)})
            continue
        if owner is None:
            unowned += 1
        else:
            owners[province] = owner

    counts = Counter(owners.values())
    return owners, {
        "date": START_DATE.isoformat(),
        "files": len(files),
        "owned": len(owners),
        "unowned": unowned,
        "countries": len(counts),
        "provinces_per_country": dict(sorted(counts.items())),
        "issues": issues,
    }
