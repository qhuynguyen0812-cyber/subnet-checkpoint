"""Offline cross-checks for two independently replayed support tickets."""
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from compare_tickets import compare_tickets, main
from test_locate_change import FIELD, chain_rpc, digest
from ticket import capture, LIMIT

DOCS = Path(__file__).parent / "docs"


def saved(name):
    return json.loads((DOCS / name).read_bytes())


def sample(values, field=FIELD, start=10, version=498, end=None):
    base = chain_rpc(values, field)

    def rpc(endpoint, method, params):
        item = base(endpoint, method, params)
        if method == "state_getRuntimeVersion":
            item["specVersion"] = version
        return item

    return capture(46, field, start, end or len(values) + 9, rpc)


def examples():
    real = saved("sn46-ticket.json")
    short = saved("sn46-browser.json")
    yield "different searches", real, short, "same_change"
    yield "subnets", real, saved("sn120-ticket.json"), "different_scope"
    yield "different settings", short, sample([None, "0x0000"], "Tempo"), "different_scope"
    forward = ["0x00", "0x01", "0x00", "0x01"]
    left = sample(forward, end=11)
    yield "different adjacent pairs", left, sample(forward, start=12), "different_change"
    yield "one shared height", left, sample(forward, start=11, end=12), "different_change"
    yield "missing pair", left, sample(forward, end=12), "inconclusive"
    yield "conflict beats incomplete", left, sample(["0x01", "0x01"]), "conflict"
    yield "runtime", left, sample(forward, version=600, end=11), "conflict"
    yield "absence vs zero", sample([None, "0x0000"], "Tempo"), sample(["0x0000", "0x0000"], "Tempo"), "conflict"
    yield "unsigned limits", *[sample(["0x0000000000000000", "0xffffffffffffffff"], "WeightsSetRateLimit") for _ in range(2)], "same_change"
    raw = ["0x0000", "0x0100", "0x0200", "0x0300"]
    yield "shared non-boundary probe", sample(raw, "Tempo"), sample([*raw[:3], "0x0400"], "Tempo"), "conflict"
    altered = json.loads(json.dumps(left).replace(digest(10), digest(8)))
    yield "block hash", left, altered, "conflict"
    shifted = json.loads(json.dumps(left).replace(digest(10), digest(12)))
    yield "hash at another height", shifted, sample(forward, start=12), "conflict"


class Comparisons(unittest.TestCase):
    def test_all_outcomes_in_both_orders(self):
        for name, a, b, expected in examples():
            with self.subTest(name=name):
                ab, ba = compare_tickets(a, b), compare_tickets(b, a)
                self.assertEqual(ab["status"], expected)
                self.assertEqual(ba["status"], expected)
                self.assertEqual(ab["shared_heights"], ba["shared_heights"])
                self.assertEqual(ab["first"], ba["second"])
                self.assertEqual(ab["second"], ba["first"])
                self.assertEqual(bool(ab["conflicts"]), expected == "conflict")

    def test_probe_disagreement_outside_change_is_not_lost(self):
        _, a, b, _ = next(e for e in examples() if e[0] == "shared non-boundary probe")
        report = compare_tickets(a, b)
        self.assertEqual(report["first"]["pair"], report["second"]["pair"])
        self.assertEqual(report["conflicts"][0]["first"]["height"], 13)
        self.assertEqual(report["conflicts"][0]["fields"], ["raw"])

    def test_replay_both_sides_even_if_different_scopes(self):
        a, b = saved("sn46-ticket.json"), saved("sn3-ticket.json")
        b["responses"]["archive"].pop()
        for pair in ((a, b), (b, a)):
            with self.assertRaises(ValueError):
                compare_tickets(*pair)

    def test_same_change_requires_no_rpc_and_exports_no_annotations(self):
        a, b = saved("sn46-ticket.json"), saved("sn46-browser.json")
        b["comments"] = "local notes only"
        with patch("checkpoint.urlopen", side_effect=AssertionError("Unexpected network access")):
            report = compare_tickets(a, b)
        self.assertEqual(report["shared_heights"], [9650156, 9650157])
        self.assertEqual(report["first"]["reads"], 62)
        self.assertEqual(report["second"]["reads"], 35)
        self.assertEqual(report["evidence"], "offline")
        for private in ("local notes", "responses", "archive_probes", "chain_getHeader"):
            self.assertNotIn(private, json.dumps(report))

    def run_cli(self, *files):
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            status = main([str(f) for f in files])
        return status, out.getvalue(), err.getvalue()

    def test_cli_distinguishes_review_and_invalid(self):
        a = DOCS / "sn46-ticket.json"
        code, out, err = self.run_cli(a, DOCS / "sn46-browser.json")
        self.assertEqual((code, json.loads(out)["status"], err), (0, "same_change", ""))
        code, out, err = self.run_cli(a, DOCS / "sn3-ticket.json")
        self.assertEqual((code, json.loads(out)["status"], err), (1, "different_scope", ""))
        with TemporaryDirectory() as folder:
            b = Path(folder) / "internal-note.json"
            for bad in (None, b'{}', b'{"a":1,"a":2}', b'null', b'\xff', b' ' * (LIMIT+1),
                        b'{"x":NaN}', b'{"x":1e2}', b'[]', b'[[[['):
                if bad is not None:
                    b.write_bytes(bad)
                code, out, err = self.run_cli(a, b)
                self.assertEqual((code, out), (2, ""))
                self.assertIn("Cannot compare", err)
                self.assertNotIn(str(b), err)
