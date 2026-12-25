"""Build a standalone support desk. Inputs are local and immutable at runtime."""
import argparse
import base64
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile

from build_queue import ROOT, DOCS, UI, csp
from build_runtime import CASES


def load_fonts():
    folder = UI / 'fonts'
    sources = json.loads((folder / 'sources.json').read_text('utf8'))
    for name in ('Geist.woff2', 'GeistMono.woff2', 'OFL.txt'):
        data = (folder / name).read_bytes()
        if hashlib.sha256(data).hexdigest() != sources[name]['sha256']:
            raise ValueError("Unexpected font input")
    return {name: base64.b64encode((folder / (name + '.woff2')).read_bytes()).decode('ascii')
            for name in ('Geist', 'GeistMono')}


def source_text():
    data = [{"name": stem, "ticket": (DOCS / (stem + '.json')).read_text('utf8'),
             "runtime": (DOCS / 'btcli' / (key + '-runtime.json')).read_text('utf8')}
            for key, stem in CASES.items()]
    # Preserve the six-block benchmark. The upgrade is a separate,
    # portable case opened through the same reader as a local attachment.
    sample = (DOCS / 'sn46-case-602.json').read_text('utf8')
    if json.loads(sample)['attachments'] != {
        'ticket': (DOCS / 'sn46-upgrade-602.json').read_text('utf8'),
        'runtime': (DOCS / 'btcli/upgrade602-runtime.json').read_text('utf8')
    }:
        raise ValueError("The v602 case diverged from its source recordings")
    from handoff import summary
    handoffs = {}
    for key, matches in (('height', [9781143, 9781144]), ('original', [9781144])):
        raw = (DOCS / ('handoff-' + key + '.json')).read_text('utf8')
        result = summary(json.loads(raw))
        if not result['simulated'] or result['matching_heights'] != matches or result['netuid'] != 46:
            raise ValueError('Invalid support handoff example')
        handoffs[key] = raw
    return ("export const records=" + json.dumps(data, separators=(',', ':')) + "\n"
            + "export const upgradeCase=" + json.dumps(sample) + "\n"
            + "export const handoffs=" + json.dumps(handoffs, separators=(',', ':')) + "\n")


def build(binary, standalone=False):
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        for name in ('ui/desk.mjs', 'ui/logic.mjs', 'ui/drawing.mjs', 'ui/handoff.mjs', 'ui/study.mjs',
                     'docs/runtime-view.mjs', 'docs/replay.mjs'):
            target = root / name
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text((ROOT / name).read_text('utf8'), encoding='utf8', newline='\n')
        (root / 'ui/records.mjs').write_text(source_text(), encoding='utf8', newline='\n')
        script = subprocess.check_output([binary, "ui/desk.mjs", "--bundle", "--format=iife",
                                          "--target=es2022", "--charset=utf8", "--legal-comments=none",
                                          "--minify"], cwd=root).decode("utf8").replace("\r\n", "\n")
    style = (UI / 'desk.css').read_text('utf8')
    for name, font in load_fonts().items():
        style = style.replace('@@' + name + '@@', font)
    license_text = (UI / 'fonts' / 'OFL.txt').read_text('utf8')
    if '</script' in script.lower() or '</style' in style.lower() or '<' in license_text:
        raise ValueError("Invalid embedded content")
    page = (UI / 'desk.html').read_text('utf8')
    for name, value in [('EDITION', 'standalone' if standalone else 'full'), ('OFL', license_text), ('CSSHASH', csp(style)), ('JSHASH', csp(script)),
                        ('CSS', style), ('JS', script)]:
        marker = '@@' + name + '@@'
        if page.count(marker) != 1:
            raise ValueError("Missing or repeated page marker " + name)
        page = page.replace(marker, value)
    return page.encode('utf8')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--esbuild', default=shutil.which('esbuild'))
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--standalone', type=Path, help='Write a single file without relative navigation.')
    args = parser.parse_args()
    if not args.esbuild:
        parser.error('Use a local esbuild 0.28.2 binary or open docs/index.html directly.')
    binary = str(Path(args.esbuild).resolve(strict=True))
    if subprocess.check_output([binary, '--version'], text=True).strip() != '0.28.2':
        parser.error('Expected esbuild 0.28.2')
    out = args.standalone or DOCS / 'index.html'
    data = build(binary, standalone=args.standalone is not None)
    if args.check:
        if out.read_bytes() != data:
            raise SystemExit('Desk page does not match the sources')
    else:
        out.write_bytes(data)
    print(out.name, len(data))
