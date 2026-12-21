import copy
import json
from pathlib import Path
import unittest

from checkpoint import storage_keys
from diff_receipts import diff


HERE = Path(__file__).resolve().parent


class ReceiptComparison(unittest.TestCase):
    def setUp(self):
        self.old = json.loads((HERE / "finney-1.json").read_bytes())
        self.new = json.loads((HERE / "finney-1-9702238.json").read_bytes())

    def set_tempo(self, peer, raw, decoded):
        key = next(k for k, v in storage_keys(1).items() if v == "Tempo")
        peer["state"]["raw"][key] = raw
        peer["state"]["values"]["Tempo"] = decoded

    def test_live_pair_and_same_block(self):
        result = diff(self.old, self.new)
        self.assertEqual((result["from_height"], result["to_height"]), (9701103, 9702238))
        self.assertEqual(result["changes"], {})
        self.assertEqual(diff(self.new, self.new)["changes"], {})

    def test_archive_pair_captures_one_change_in_consecutive_blocks(self):
        before, after = [json.loads((HERE / "docs" / f"sn46-{h}.json").read_bytes())
                         for h in (9650156, 9650157)]
        proof = json.loads((HERE / "docs" / "sn46-block-evidence.json").read_bytes())
        self.assertEqual(proof["blocks"][1]["parent"], before["hashes"][0])
        self.assertEqual(proof["blocks"][1]["hash"], after["hashes"][0])
        self.assertEqual(diff(before, after)["changes"],
                         {"CommitRevealWeightsEnabled": {"before": True, "after": False}})
        after["peers"][0]["state"]["runtime"] = ["node-subtensor", 502]
        with self.assertRaisesRegex(ValueError, "runtime"):
            diff(before, after)

    def test_two_endpoints_of_one_operator_do_not_count_as_two_providers(self):
        self.old["peers"][1]["endpoint"] = "archive"
        with self.assertRaisesRegex(ValueError, "OnFinality"):
            diff(self.old, self.new)

    def test_new_override_and_removal(self):
        for peer in self.new["peers"]:
            self.set_tempo(peer, None, None)
        self.assertEqual(diff(self.old, self.new)["changes"], {"Tempo": {"before": 99, "after": None}})
        for peer in self.old["peers"]:
            self.set_tempo(peer, "0x0000", 0)
        self.assertEqual(diff(self.old, self.new)["changes"]["Tempo"]["before"], 0)

    def test_runtime_change_requires_a_different_block(self):
        altered = copy.deepcopy(self.old)
        for report in (altered, self.new):
            for peer in report["peers"]:
                peer["state"]["runtime"] = ["node-subtensor", 600]
        with self.assertRaisesRegex(ValueError, "runtime"):
            diff(self.old, altered)
        self.assertEqual(diff(self.old, self.new)["changes"], {})

    def test_decimal_runtime_cannot_masquerade_as_an_integer(self):
        self.new["peers"][1]["state"]["runtime"][1] = float(self.new["peers"][1]["state"]["runtime"][1])
        with self.assertRaisesRegex(ValueError, "runtime"):
            diff(self.old, self.new)

    def test_invalid_receipts(self):
        def peer_value(d):
            self.set_tempo(d["peers"][0], "0x6400", 100)
        cases = [
            lambda d: d.update(status="different_storage"),
            lambda d: d.update(netuid=2),
            lambda d: d["peers"][1].update(endpoint="finney"),
            lambda d: d["peers"][0]["state"]["values"].update(NetworksAdded=1),
            lambda d: d["peers"][0].update(finalized_height=d["height"] - 1),
            lambda d: d["hashes"].pop(),
            peer_value,
        ]
        for mutate in cases:
            with self.subTest(mutate=mutate):
                bad = copy.deepcopy(self.new)
                mutate(bad)
                with self.assertRaises(ValueError):
                    diff(self.old, bad)
        with self.assertRaisesRegex(ValueError, "chronological"):
            diff(self.new, self.old)

    def test_conflicting_data_at_one_height(self):
        bad = copy.deepcopy(self.old)
        for peer in bad["peers"]:
            self.set_tempo(peer, "0x6400", 100)
        with self.assertRaisesRegex(ValueError, "same block"):
            diff(self.old, bad)


if __name__ == "__main__":
    unittest.main()
