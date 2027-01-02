"""Upload a verified site ZIP privately or use the installed publisher over the admin SSH profile."""
import argparse
import hashlib
from pathlib import Path
import re
import shlex
import subprocess

from site_bundle import checked_archive

ROOT = Path(__file__).resolve().parents[1]


def remote_command(digest, install=False):
    if install:
        commit = subprocess.check_output(["git", "rev-parse", "HEAD"], cwd=ROOT, text=True).strip()
        command = shlex.quote(f"publish-site {commit} {digest}")
        return (f"runuser -u deploy1444 -- env SSH_ORIGINAL_COMMAND={command} "
                "/usr/bin/python3 -I /srv/1444eu/ci/publish.py")

    # The remote directory is private and unique, even for repeated uploads.
    script = f"""set -eu
test "$(uname -s)" = Linux
command -v sha256sum >/dev/null
umask 077
dir=$(mktemp -d "$HOME/1444-release.XXXXXXXXXX")
cd "$dir"
cat > 1444-site.zip.part
printf '%s  1444-site.zip.part\\n' '{digest}' | sha256sum -c - >/dev/null
mv 1444-site.zip.part 1444-site.zip
printf 'Verified private release: %s/1444-site.zip\\n' "$dir"
"""
    return "sh -c " + shlex.quote(script)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("host", help="SSH host alias with a verified host key, e.g. 1444eu")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--check", action="store_true", help="Validate the local package without connecting")
    mode.add_argument("--install", action="store_true",
                      help="Back up the current site and install all verified files")
    args = parser.parse_args()
    if not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9_.-]*", args.host):
        parser.error("Use an SSH host alias from your local configuration")
    payload = checked_archive(ROOT / "game.html")
    digest = hashlib.sha256(payload).hexdigest()
    print(f"1444-site.zip: {len(payload)} bytes, SHA-256 {digest}", flush=True)
    if not args.check:
        subprocess.run(["ssh", "-T", "-o", "StrictHostKeyChecking=yes",
                        "-o", "ClearAllForwardings=yes", "-o", "ForwardAgent=no",
                        "-o", "ConnectTimeout=12", args.host, remote_command(digest, args.install)],
                       input=payload, check=True)


if __name__ == "__main__":
    main()
