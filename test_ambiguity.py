"""Cross-check all 108 ordered comparisons using independent set logic."""
from contextlib import redirect_stdout, redirect_stderr
from io import StringIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch
import json
import unittest

from ambiguity import experiment, load_pairs, main, replay_export


class AmbiguityStudy(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pairs = load_pairs()
        cls.result = experiment(cls.pairs)

    def test_independent_enumeration(self):
        base = {(view["netuid"], block["hash"]): block["fields"]
                for _, _, view in self.pairs for block in view["blocks"]}
        self.assertEqual(len(base), 6)
        self.assertEqual(len(self.result["cases"]), 18)
        for case in self.result["cases"]:
            src = case["source_subnet"], case["source_hash"]
            ref = base[src]
            names = tuple(ref) if case["mode"] == "three_values" else ("tempo",)
            matches = {identity for identity, fields in base.items()
                       if (case["mode"] != "tempo_with_id" or src[0] == identity[0])
                       and all(fields[n]["effective"] == ref[n]["effective"] for n in names)}
            self.assertEqual(matches, {(m["netuid"], m["hash"]) for m in case["matches"]})
            self.assertIn(src, matches)
            self.assertEqual(len(matches), len(case["matches"]))

    def test_different_subnet_vs_same_subnet(self):
        totals = self.result["totals"]
        for mode, hits, other, remaining, excluded in (
                ("tempo_only", 36, 16, 14, 0), ("three_values", 20, 8, 6, 0),
                ("tempo_with_id", 20, 0, 14, 16)):
            self.assertEqual(totals[mode], {"comparisons": 36, "matching": hits,
                "other_subnet": other, "same_subnet_other_block": remaining,
                "excluded_by_id": excluded, "ambiguous_reports": 6})

    def test_duplicates_do_not_count_twice(self):
        with self.assertRaises(ValueError):
            experiment(self.pairs + self.pairs[:1])

    def test_summary_replays(self):
        saved = Path(__file__).parent / "docs" / "btcli" / "ambiguity.json"
        self.assertEqual(self.result, json.loads(saved.read_bytes()))
        self.assertFalse(self.result["recordings_authenticated"])
        self.assertTrue(self.result["reports_simulated"])


class CheckSavedReplay(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.study = experiment(load_pairs())
        cls.export_text = json.dumps(replay_export(cls.study))

    def setUp(self):
        self.folder = TemporaryDirectory()
        self.addCleanup(self.folder.cleanup)
        self.path = Path(self.folder.name) / "finney replay.json"
        self.saved = json.loads(self.export_text)

    def run_cli(self, expected, content=None):
        if content is not None:
            self.path.write_bytes(content)
        out, err = StringIO(), StringIO()
        with redirect_stdout(out), redirect_stderr(err):
            code = main(["--check-replay", str(self.path)])
        self.assertEqual(code, expected)
        if expected:
            self.assertEqual(out.getvalue(), "")
            self.assertTrue(err.getvalue())
            self.assertNotIn("private-data", err.getvalue())
            self.assertNotIn(str(self.path), err.getvalue())
            return err.getvalue()
        self.assertEqual(err.getvalue(), "")
        return json.loads(out.getvalue())

    def test_default_output_is_unchanged(self):
        out = StringIO()
        with redirect_stdout(out):
            self.assertEqual(main([]), 0)
        self.assertEqual(json.loads(out.getvalue()), self.study)

    def test_verified_summary_does_not_authenticate(self):
        data = json.dumps(self.saved, sort_keys=True, indent=1).encode("utf-8-sig")
        self.assertEqual(self.run_cli(0, data), {
            "matches_reference": True, "network": "Finney", "reports": 18,
            "comparisons": 108, "reports_simulated": True,
            "recordings_authenticated": False})
        self.assertEqual(self.path.read_bytes(), data)

    def test_changed_height_with_identical_totals(self):
        row = self.saved["results"][1]["cases"][1]
        row["matches"][0]["height"] += 1
        msg = self.run_cli(1, json.dumps(self.saved).encode())
        self.assertIn("$.results[1].cases[1].matches[0].height", msg)

    def test_float_bool_and_integer_are_not_interchangeable(self):
        self.saved["recordings_authenticated"] = 0
        self.assertIn("$.recordings_authenticated", self.run_cli(1, json.dumps(self.saved).encode()))
        self.saved["recordings_authenticated"] = False
        self.saved["results"][0]["other_subnet"] = 16.0
        self.run_cli(2, json.dumps(self.saved).encode())

    def test_unexpected_fields_and_missing_source(self):
        self.saved["private-data"] = "private-data"
        self.assertIn("extra fields", self.run_cli(1, json.dumps(self.saved).encode()))
        del self.saved["private-data"]
        del self.saved["results"][2]["cases"][4]["source_hash"]
        self.assertIn("$.results[2].cases[4].source_hash", self.run_cli(1, json.dumps(self.saved).encode()))

    def test_wrong_shape_and_repeated_match(self):
        self.run_cli(1, b"null")
        cases = self.saved["results"][2]["cases"]
        cases[1]["matches"].append(cases[1]["matches"][0])
        self.assertIn("matches expects", self.run_cli(1, json.dumps(self.saved).encode()))
        cases.pop()
        self.assertIn("cases expects", self.run_cli(1, json.dumps(self.saved).encode()))

    def test_read_errors_fail_closed(self):
        self.run_cli(2)
        for data in [b'{"private-data":0,"private-data":1}', b"[", b"\xff", b" " * 1048577,
                     b"[" * 1500 + b"]" * 1500]:
            with self.subTest(size=len(data)):
                self.run_cli(2, data)

    def test_reference_error_is_distinct_from_a_mismatch(self):
        with patch("ambiguity.load_pairs", side_effect=ValueError("private-data")):
            self.assertIn("reference files", self.run_cli(2, json.dumps(self.saved).encode()))


if __name__ == "__main__":
    unittest.main()
