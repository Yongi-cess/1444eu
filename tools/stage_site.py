"""Upload a verified build to Linux. Use --install to switch the 1444eu game to it."""
import argparse
import hashlib
from pathlib import Path
import re
import shlex
import subprocess
from zipfile import ZipFile

ROOT = Path(__file__).resolve().parents[1]


def release():
    payload = (ROOT / "dist" / "index.html").read_bytes()
    with ZipFile(ROOT / "1444-site.zip") as bundle:
        if (bundle.namelist() != ["index.html"] or bundle.read("index.html") != payload
                or (ROOT / "game.html").read_bytes() != payload):
            raise ValueError("Inconsistent build. Run tools/build_game.py --site first.")
    return payload


def remote_command(digest, install=False):
    # The remote directory is private and unique, even for repeated uploads.
    script = f"""set -eu
test "$(uname -s)" = Linux
command -v sha256sum >/dev/null
umask 077
"""
    if install:
        script += f"""site=/srv/1444eu
test -f "$site/admin/image" && test -f "$site/www/index.html" || exit 1
exec 9>"$site/admin/update.lock"
flock -n 9
if printf '%s  %s\\n' '{digest}' "$site/www/index.html" | sha256sum -c - >/dev/null 2>&1; then
    cat >/dev/null
    echo "This release is already installed."
    exit 0
fi
"""
    script += f"""
dir=$(mktemp -d "$HOME/1444-release.XXXXXXXXXX")
cd "$dir"
cat > index.html.part
printf '%s  index.html.part\\n' '{digest}' | sha256sum -c - >/dev/null
mv index.html.part index.html
printf 'Verified private release: %s/index.html\\n' "$dir"
"""
    if install:
        script += """cp "$site/www/index.html" previous.html
next=$(mktemp "$site/admin/index.XXXXXXXXXX")
install -m 0644 index.html "$next"
mv -f "$next" "$site/www/index.html"
printf 'Release installed. Previous version: %s/previous.html\\n' "$dir"
"""
    return "sh -c " + shlex.quote(script)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="SSH host alias with a verified host key, e.g. 1444eu")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate the local package without connecting")
    mode.add_argument("--install", action="store_true",
                      help="Back up and atomically replace /srv/1444eu/www/index.html")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", args.host):
        parser.error("Use an SSH host alias from your local configuration")
    payload = release()
    digest = hashlib.sha256(payload).hexdigest()
    print(f"index.html: {len(payload)} bytes, SHA-256 {digest}", flush=True)
    if not args.check:
        subprocess.run(["ssh", "-T", "-o", "StrictHostKeyChecking=yes",
                        "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no",
                        "-o", "ConnectTimeout=12", args.host, remote_command(digest, args.install)],
                       input=payload, check=True)


if __name__ == "__main__":
    main()
