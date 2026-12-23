"""Pin both historical SN46 recordings and refuse invented version data."""
import json
from pathlib import Path
import unittest

from build_desk import source_text
from runtime_view import compare
from test_upgrade import archive_for, never
from ticket import replay_pinned
from verify_ticket import verify

ROOT = Path(__file__).parent
DOCS = ROOT / "docs"
HEIGHTS = [9781143, 9781144]
HASHES = [
    "0x70ed67b1114e06eef1cf0f96bd86dac57be401743ad1c8dda9c0e88c03609393",
    "0x0c31d458f86debfcea5130b3c81b5b6a863f267d5a4c63c16ae4ec724c8d5ad3",
]


def load(name):
    return json.loads((DOCS / name).read_bytes())


class Finney602(unittest.TestCase):
    def setUp(self):
        self.ticket = load("sn46-upgrade-602.json")
        self.runtime = load("btcli/upgrade602-runtime.json")

    def test_pinned_values(self):
        observation, by_hash = replay_pinned(self.ticket)
        self.assertEqual(observation["netuid"], 46)
        self.assertEqual(observation["range"], HEIGHTS)
        self.assertEqual(observation["status"], "equal_endpoints")
        self.assertEqual([p["hash"] for p in observation["archive_probes"]], HASHES)
        self.assertEqual([by_hash[h][1] for h in HASHES], [601, 602])
        self.assertEqual(verify(self.ticket, never)["status"], "no_boundary")

    def test_saved_check_includes_both_providers_and_parent(self):
        saved = load("sn46-upgrade-602-check.json")
        check = verify(self.ticket, archive_for(self.ticket), adjacent=True)
        self.assertEqual(check["relation"], "equal_adjacent")
        self.assertEqual(set(saved["peers"]), {"archive", "onfinality"})
        for provider, peer in saved["peers"].items():
            self.assertGreaterEqual(peer["finalized_height"], HEIGHTS[-1])
            self.assertEqual(peer["parent_hash"], HASHES[0])
            self.assertEqual(peer["status"], "confirmed")
            for key in ("status", "parent_hash", "requests", "before", "after"):
                self.assertEqual(peer[key], check["peers"][provider][key])

    def test_effective_value_and_storage_are_distinct(self):
        result = compare(self.ticket, self.runtime)
        self.assertFalse(result["review"])
        self.assertEqual([b["runtime"] for b in result["blocks"]], [601, 602])
        for b in result["blocks"]:
            fields = b["fields"]
            self.assertIs(fields["commit_reveal_weights_enabled"]["effective"], False)
            self.assertEqual(fields["tempo"]["effective"], 360)
            limit = fields["weights_rate_limit"]
            self.assertEqual((limit["raw"], limit["stored"], limit["relation"], limit["effective"]),
                             (None, None, "absent", 100))

    def test_portable_case_keeps_the_exact_ticket_and_calls(self):
        case = load("sn46-case-602.json")
        self.assertIs(case["simulated"], True)
        self.assertEqual(json.loads(case["attachments"]["ticket"]), self.ticket)
        self.assertEqual(json.loads(case["attachments"]["runtime"]), self.runtime)
        self.assertIn("export const upgradeCase=", source_text())
        result = compare(self.ticket, self.runtime, json.loads(case["report"]))
        self.assertEqual(result["matching_heights"], HEIGHTS)
        self.assertFalse(result["recordings_authenticated"])

    def test_601_and_602_recordings_are_not_interchangeable(self):
        with self.assertRaises(ValueError):
            compare(self.ticket, load("btcli/upgrade-runtime.json"))
        with self.assertRaises(ValueError):
            compare(load("sn46-upgrade-601.json"), self.runtime)

    def test_reject_unchecked_or_mistyped_version_without_any_rpc(self):
        version = self.ticket["responses"]["archive"][7][2]
        for v in [603, "602", 602.0, None, True]:
            version["specVersion"] = v
            with self.subTest(version=v), self.assertRaises(ValueError):
                verify(self.ticket, never, adjacent=True)

    def test_layout_is_cross_checked_for_three_subnets(self):
        rows = json.loads((ROOT / "layout-602.json").read_bytes())
        self.assertEqual([r["netuid"] for r in rows], [1, 46, 120])
        self.assertEqual(len({r["metadata_sha256"] for r in rows}), 1)
        for r in rows:
            self.assertEqual(r["runtime"], ["node-subtensor", 602])
            self.assertEqual(r["height"], 9782791)
            self.assertEqual(r["metadata_version"], 14)
            self.assertEqual(set(r["services"]), {"archive", "onfinality"})
            self.assertEqual(len(r["fields"]), 4)
