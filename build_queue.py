"""Bundle the isolated ticket queue without any downloads or runtime dependencies."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parent
DOCS = ROOT / "docs"
UI = ROOT / "ui"


def embedded():
    from test_compare_tickets import sample
    v = ['0x0000', '0x0100', '0x0200', '0x0300']
    conflict = [sample(v, "Tempo"), sample(v, "Tempo", end=11),
                sample(v[:3] + ["0x0400"], "Tempo")]
    names = ["sn46-ticket", "sn120-ticket", "sn46-browser", "sn3-ticket"]
    data = {"sample": [(DOCS / (name + ".json")).read_text(encoding="utf8") for name in names],
            "upgrade": [(DOCS / name).read_text(encoding="utf8")
                        for name in ("sn46-browser.json", "sn46-upgrade-601.json")],
            "simulation": [json.dumps(t, sort_keys=True, separators=(",", ":")) for t in conflict]}
    return "export const demos = " + json.dumps(data, separators=(",", ":")) + "\n"


def csp(body):
    return base64.b64encode(hashlib.sha256(body.encode("utf-8")).digest()).decode("ascii")


def build(binary):
    with tempfile.TemporaryDirectory() as work:
        root = Path(work)
        for name in ["ui/queue-panel.mjs", "docs/compare.mjs",
                     "docs/review-queue.mjs", "docs/replay.mjs"]:
            (root / name).parent.mkdir(exist_ok=True)
            (root / name).write_text((ROOT / name).read_text(encoding="utf8"),
                                     encoding="utf8", newline="\n")
        (root / "ui/embedded.mjs").write_text(embedded(), encoding="utf8", newline="\n")
        code = subprocess.check_output([binary, "ui/queue-panel.mjs", "--bundle", "--format=iife",
                                        "--target=es2022", "--charset=utf8", "--legal-comments=none",
                                        "--minify"], cwd=root).decode("utf8").replace("\r\n", "\n")
    css = (UI / "queue.css").read_text(encoding="utf8")
    if "</script" in code.lower() or "</style" in css.lower():
        raise ValueError("Unsafe embedded HTML")
    page = (UI / "queue.html").read_text(encoding="utf8")
    for marker, replacement in [("CSSHASH", csp(css)), ("JSHASH", csp(code)), ("CSS", css), ("JS", code)]:
        if page.count("@@" + marker + "@@") != 1:
            raise ValueError("Missing or repeated marker " + marker)
        page = page.replace("@@" + marker + "@@", replacement)
    return page.encode("utf8")


if __name__ == "__main__":
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("--esbuild", default=shutil.which("esbuild"), help="Path to esbuild 0.28.2")
    cli.add_argument("--check", action="store_true", help="Compare without writing")
    args = cli.parse_args()
    if not args.esbuild:
        cli.error("Provide a local esbuild 0.28.2 executable, or use the included docs/queue.html.")
    binary = str(Path(args.esbuild).resolve(strict=True))
    if subprocess.check_output([binary, "--version"], text=True).strip() != "0.28.2":
        cli.error("Use esbuild 0.28.2 to reproduce this build.")
    blob = build(binary)
    dest = DOCS / "queue.html"
    if args.check:
        if blob != dest.read_bytes():
            raise SystemExit("Queue page differs from the checked-in build.")
    else:
        dest.write_bytes(blob)
    print(dest.name, len(blob), hashlib.sha256(blob).hexdigest())
