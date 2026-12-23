"""Cross-check all 108 ordered comparisons using independent set logic."""
from pathlib import Path
import json
import unittest

from ambiguity import experiment, load_pairs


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


if __name__ == "__main__":
    unittest.main()
