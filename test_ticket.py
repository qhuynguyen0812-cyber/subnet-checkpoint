"""Tests for live recording and disconnected ticket replay."""
from pathlib import Path
from unittest.mock import patch
import json
import unittest

from test_locate_change import FIELD, chain_rpc
from ticket import capture, render, replay, unique_object

DOCS = Path(__file__).parent / "docs"


def small():
    return capture(46, FIELD, 10, 12, chain_rpc(["0x01", "0x00", "0x00"]))


class Tickets(unittest.TestCase):
    def test_replay_public_case_without_any_network(self):
        ticket = json.loads((DOCS / "sn46-ticket.json").read_bytes())
        earlier = json.loads((DOCS / "sn46-search.json").read_bytes())
        with patch("urllib.request.urlopen", side_effect=AssertionError("unexpected network access")), \
             patch("checkpoint.urlopen", side_effect=AssertionError("unexpected network access")):
            self.assertEqual(replay(ticket), earlier)
            text = render(ticket)
        self.assertIn("9650156 | true | 0x01", text)
        self.assertIn("9650157 | false | 0x00", text)
        self.assertIn("11 distinct heights across 501 blocks", text)

    def test_equal_endpoints_do_not_imply_stability(self):
        recording = capture(46, FIELD, 10, 12, chain_rpc(["0x01", "0x00", "0x01"]))
        self.assertEqual(recording["responses"]["onfinality"], [])
        text = render(recording)
        self.assertIn("Inconclusive", text)
        self.assertNotIn("agreed", text)

    def test_distinguishes_absence_and_explicit_zero(self):
        recording = capture(46, "Tempo", 10, 11, chain_rpc([None, "0x0000"], "Tempo"))
        text = render(recording)
        self.assertIn("10 | absent | absent", text)
        self.assertIn("11 | 0 | 0x0000", text)

    def test_silent_extra_or_missing_responses(self):
        for service in ("archive", "onfinality"):
            for extra in (False, True):
                recording = small()
                queue = recording["responses"][service]
                if extra:
                    queue.append(queue[0])
                else:
                    queue.pop()
                with self.subTest(service=service, extra=extra), self.assertRaises(ValueError):
                    replay(recording)

    def test_reordered_calls_and_changed_request(self):
        recording = small()
        queue = recording["responses"]["archive"]
        queue[0], queue[1] = queue[1], queue[0]
        with self.assertRaisesRegex(ValueError, "Unexpected request"):
            replay(recording)
        queue[0], queue[1] = queue[1], queue[0]
        queue[0][1] = [False]  # False can compare equal to the integer zero in Python.
        with self.assertRaisesRegex(ValueError, "Unexpected request"):
            replay(recording)

    def test_bad_summary_even_if_truthy_integer_replaces_boolean(self):
        for value in [False, 1, "true"]:
            recording = json.loads(json.dumps(small()))
            recording["observation"]["before"]["value"] = value
            with self.subTest(value=value), self.assertRaisesRegex(ValueError, "summary"):
                replay(recording)

    def test_changed_parent_or_second_archive(self):
        for failure in ("parent", "storage"):
            recording = small()
            queue = recording["responses"]["onfinality"]
            if failure == "parent":
                queue[-1][2]["parentHash"] = "0x" + "ab" * 32
            else:
                reads = [r for m, _, r in queue if m == "state_queryStorageAt"]
                reads[0][0]["changes"][-1][1] = "0x00"
            with self.subTest(failure=failure), self.assertRaises(ValueError):
                replay(recording)

    def test_ambiguous_json_and_unknown_formats(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            json.loads('{"observation":{"status":"x","status":"y"}}', object_pairs_hook=unique_object)
        recording = small()
        recording["format"] = "unknown"
        with self.assertRaises(ValueError):
            replay(recording)
