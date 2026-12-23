"""Bundle a static, offline BTCLI comparison page using a local esbuild binary."""
import argparse
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from build_queue import ROOT, DOCS, UI, csp

CASES = {"sn46": "sn46-ticket", "sn3": "sn3-ticket", "upgrade": "sn46-upgrade-601"}


def build(binary):
    cases = {name: {"ticket": (DOCS / (stem + ".json")).read_text("utf8"),
                    "runtime": (DOCS / "btcli" / (name + "-runtime.json")).read_text("utf8")}
             for name, stem in CASES.items()}
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp)
        for path in ("ui/runtime-panel.mjs", "docs/runtime-view.mjs", "docs/replay.mjs"):
            dst = root / path
            dst.parent.mkdir(exist_ok=True)
            dst.write_text((ROOT / path).read_text("utf8"), encoding="utf8", newline="\n")
        (root / "ui/runtime-data.mjs").write_text("export const cases = " + json.dumps(cases),
                                                 encoding="utf8", newline="\n")
        code = subprocess.check_output([binary, "ui/runtime-panel.mjs", "--bundle", "--format=iife",
                                        "--target=es2022", "--charset=utf8", "--legal-comments=none",
                                        "--minify"], cwd=root).decode("utf8").replace("\r\n", "\n")
    css = (UI / "runtime.css").read_text("utf8")
    if "</script" in code.lower() or "</style" in css.lower():
        raise ValueError("Invalid embedded content")
    page = (UI / "runtime.html").read_text("utf8")
    for key, value in [("CSSHASH", csp(css)), ("JSHASH", csp(code)), ("CSS", css), ("JS", code)]:
        marker = "@@" + key + "@@"
        if page.count(marker) != 1:
            raise ValueError("Invalid HTML template")
        page = page.replace(marker, value)
    return page.encode("utf8")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--esbuild", default=shutil.which("esbuild"))
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    if not args.esbuild:
        parser.error("Use a local esbuild 0.28.2 binary or open docs/btcli.html directly.")
    binary = str(Path(args.esbuild).resolve(strict=True))
    if subprocess.check_output([binary, "--version"], text=True).strip() != "0.28.2":
        parser.error("Expected esbuild 0.28.2")
    out = DOCS / "btcli.html"
    data = build(binary)
    if args.check:
        if out.read_bytes() != data:
            raise SystemExit("BTCLI page does not match the sources")
    else:
        out.write_bytes(data)
    print(out.name, len(data))
