"""Offline tests using two recorded Finney responses per height."""
from collections import deque
from copy import deepcopy
import json
from pathlib import Path
import unittest
from unittest.mock import patch

from checkpoint import storage_keys
from impact import capture, render, replay_impact
from ticket import SERVICES


SAMPLE = Path(__file__).parent / "docs" / "sn46-impact.json"


class ImpactTest(unittest.TestCase):
    def setUp(self):
        self.bundle = json.loads(SAMPLE.read_bytes())
        self.data = self.bundle["responses"]
        self.queue = self.data["onfinality"]

    def change(self, service, subnet, name, value, side=-1):
        key = next(k for k, n in storage_keys(subnet).items() if n == name)
        rows = [result[0]["changes"] for method, _, result in self.data[service]
                if method == "state_queryStorageAt"][side]
        next(row for row in rows if row[0] == key)[1] = value

    def test_full_capture_round_trip_with_one_batch_per_block(self):
        queues = {s: deque(q) for s, q in self.data.items()}

        def rpc(service, method, params):
            saved_method, saved_params, value = queues[service].popleft()
            self.assertEqual((method, params), (saved_method, saved_params))
            return value

        result = capture(self.bundle["ticket"], self.bundle["controls"], rpc)
        self.assertEqual(result, self.bundle)
        for queue in self.data.values():
            self.assertEqual(len(queue), 10)
            counts = [len(args[0]) for method, args, _ in queue if method == "state_queryStorageAt"]
            self.assertEqual(counts, [10, 10])
        self.assertFalse(any(queues.values()))

    def test_offline_replay_distinguishes_absent_from_false(self):
        with patch("urllib.request.OpenerDirector.open", side_effect=AssertionError("Network")):
            report = replay_impact(self.bundle)
        rows = {x["netuid"]: x for x in report["rows"]}
        self.assertEqual([n for n, row in rows.items() if row["changed"]], [46])
        self.assertIsNone(rows[80]["after"]["value"])
        self.assertIs(rows[44]["after"]["value"], False)
        self.assertIn("absent", render(report))

    def test_two_new_replies_must_match_the_original_runtime(self):
        for rows in self.data.values():
            version = next(r for op, _, r in rows if op == "state_getRuntimeVersion")
            version["specVersion"] = 502
        self.bundle["report"]["blocks"][0]["runtime"][1] = 502
        with self.assertRaisesRegex(ValueError, "runtime"):
            replay_impact(self.bundle)

    def test_a_second_change_including_an_absent_entry(self):
        for service in SERVICES:
            self.change(service, 80, "CommitRevealWeightsEnabled", "0x00")
        row = self.bundle["report"]["rows"][3]
        row.update(changed=True, after={"raw": "0x00", "value": False})
        self.assertIn("46, 80", render(replay_impact(self.bundle)))

    def test_input_rejected_before_network(self):
        def never(*args):
            self.fail("Unexpected network call")
        ticket = self.bundle["ticket"]
        for bad in ([], [1, 1], [46], [False], [-1], [65536], list(range(16))):
            with self.subTest(bad=bad), self.assertRaises(ValueError):
                capture(ticket, bad, never)
        ticket["observation"]["after"]["raw"] = "0x01"
        with self.assertRaises(ValueError):
            capture(ticket, [1], never)

    def test_disagreement_on_a_control_stops_the_report(self):
        self.change("onfinality", 44, "CommitRevealWeightsEnabled", "0x01")
        with self.assertRaisesRegex(ValueError, "disagree"):
            replay_impact(self.bundle)

    def test_absent_subnet_cannot_count_as_unchanged(self):
        for service in SERVICES:
            self.change(service, 114, "NetworksAdded", None, 0)
        with self.assertRaisesRegex(ValueError, "unconfirmed"):
            replay_impact(self.bundle)

    def test_checked_against_original_observation(self):
        for service in SERVICES:
            self.change(service, 46, "CommitRevealWeightsEnabled", "0x01")
        with self.assertRaisesRegex(ValueError, "ticket value"):
            replay_impact(self.bundle)

    def test_parent_and_finality_are_required(self):
        for i, field, value in [(7, "parentHash", "0x" + "ab"*32), (7, "number", "0x0"),
                                (2, "number", "0x1"), (8, "specVersion", 9999),
                                (8, "specVersion", 498.0)]:
            record = deepcopy(self.bundle)
            record["responses"]["archive"][i][2][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                replay_impact(record)

    def test_wrong_chain_and_wrong_block(self):
        for i in (0, 3, 6):
            record = deepcopy(self.bundle)
            record["responses"]["onfinality"][i][2] = "0x" + "cd"*32
            with self.subTest(index=i), self.assertRaises(ValueError):
                replay_impact(record)

    def test_bad_scale_bool(self):
        self.change("archive", 1, "CommitRevealWeightsEnabled", "0x02")
        with self.assertRaisesRegex(ValueError, "bool"):
            replay_impact(self.bundle)

    def test_reordered_keys_are_valid_but_duplicates_are_not(self):
        entries = self.queue[-1][2][0]["changes"]
        entries.reverse()
        self.assertEqual(replay_impact(self.bundle), self.bundle["report"])
        entries[1] = entries[0]
        with self.assertRaisesRegex(ValueError, "duplicate"):
            replay_impact(self.bundle)

    def test_no_silent_omission_or_addition(self):
        for mode in ("missing", "unused", "different"):
            record = deepcopy(self.bundle)
            queue = record["responses"]["archive"]
            if mode == "unused":
                queue.append(queue[0])
            elif mode == "missing":
                queue.pop()
            else:
                queue[-1][1][0].pop()
            with self.subTest(mode=mode), self.assertRaises(ValueError):
                replay_impact(record)

    def test_reject_forged_summary_and_edited_scope(self):
        self.bundle["report"]["rows"][0]["changed"] = False
        with self.assertRaisesRegex(ValueError, "comparison"):
            replay_impact(self.bundle)
        self.bundle["controls"].pop()
        with self.assertRaisesRegex(ValueError, "request"):
            replay_impact(self.bundle)


if __name__ == "__main__":
    unittest.main()
