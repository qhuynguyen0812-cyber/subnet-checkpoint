"""A real runtime upgrade with matching settings, and adversarial replays."""
import json
from pathlib import Path
import unittest

from test_runtimes import FIELD, upgraded
from ticket import capture, render, replay_pinned
from verify_ticket import verify

DOCS = Path(__file__).parent / "docs"


def saved():
    return json.loads((DOCS / "sn46-upgrade-601.json").read_bytes())


def never(*args):
    raise AssertionError("unexpected network request")


def archive_for(ticket, edit=None):
    # Reproduce the nine real replies and a parent header for both mock peers.
    records = ticket["responses"]["archive"]
    start, end = ticket["observation"]["archive_probes"]
    rows = [*records[:7], ["chain_getHeader", [end["hash"]],
                           {"number": hex(end["height"]), "parentHash": start["hash"]}], *records[7:]]
    calls = {"archive": 0, "onfinality": 0}

    def read(service, method, params):
        i = calls[service]
        calls[service] += 1
        op, args, body = rows[i]
        if op != method or args != params:
            raise AssertionError((op, method, args, params))
        return edit(i, body) if edit and service == "onfinality" else body

    return read


class UpgradeChecks(unittest.TestCase):
    def test_two_heights_one_explicitly_disabled_setting(self):
        ticket = saved()
        observation, by_hash = replay_pinned(ticket)
        self.assertEqual(observation["status"], "equal_endpoints")
        self.assertEqual(observation["range"], [9773891, 9773892])
        self.assertEqual([by_hash[p["hash"]][1] for p in observation["archive_probes"]], [600, 601])
        for p in observation["archive_probes"]:
            self.assertEqual(p["raw"], "0x00")
            self.assertIs(p["value"], False)
        self.assertEqual([len(t) for t in ticket["responses"].values()], [9, 0])
        text = render(ticket)
        self.assertIn("Matching stored values at consecutive heights", text)
        self.assertIn("9773892 / v601 / 0x00", text)
        self.assertNotIn("inside the range", text)
        self.assertEqual(verify(ticket, never)["status"], "no_boundary")

    def test_explicit_check_matches_the_separate_two_archive_observation(self):
        ticket = saved()
        recorded = json.loads((DOCS / "sn46-upgrade-check.json").read_bytes())
        report = verify(ticket, archive_for(ticket), adjacent=True)
        self.assertEqual(report["relation"], "equal_adjacent")
        self.assertEqual(report["status"], "confirmed")
        for name, peer in report["peers"].items():
            for key in ["parent_hash", "before", "after", "requests", "status"]:
                self.assertEqual(peer[key], recorded["peers"][name][key])
            self.assertEqual(peer["requests"], 10)

    def test_unrecognized_runtime_and_altered_summary_fail_before_network(self):
        for key in ("runtime", "summary", "bytes", "extra"):
            ticket = saved()
            rows = ticket["responses"]["archive"]
            if key == "runtime":
                rows[7][2]["specVersion"] = 603
            elif key == "summary":
                ticket["observation"]["archive_probes"][1]["value"] = True
            elif key == "bytes":
                rows[8][2][0]["changes"][-1][1] = "0x01"
            else:
                ticket["responses"]["onfinality"].append(rows[0])
            with self.subTest(key=key), self.assertRaises(ValueError):
                verify(ticket, never, adjacent=True)

    def test_recheck_disputes_parent_and_runtime(self):
        ticket = saved()
        for k, patch, reason in [(7, {"parentHash": "0x" + "a"*64}, "parent_link"),
                                 (8, {"specVersion": 600}, "runtime_version")]:
            read = archive_for(ticket, lambda i, obj: {**obj, **patch} if k == i else obj)
            report = verify(ticket, read, adjacent=True)
            self.assertEqual(report["status"], "conflict")
            self.assertEqual(report["peers"]["onfinality"]["reason"], reason)

    def test_hidden_flip_over_a_gap_never_probes(self):
        values = ["0x01", "0x00", "0x01"]
        ticket = capture(46, FIELD, 10, 12, upgraded(values, versions=(600, 600, 601)))
        self.assertEqual(verify(ticket, never, adjacent=True)["status"], "no_boundary")
        self.assertIn("Inconclusive", render(ticket))

    def test_missing_override_stays_absent(self):
        rpc = upgraded([None, None], versions=(600, 601))
        ticket = capture(46, FIELD, 10, 11, rpc)
        self.assertIn("Runtime defaults", render(ticket))
        result = verify(ticket, rpc, adjacent=True)
        self.assertEqual(result["status"], "confirmed")
        self.assertIsNone(result["after"]["raw"])
