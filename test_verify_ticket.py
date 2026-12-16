"""Acceptance tests for the read-only, two-archive confirmation command."""
from pathlib import Path
import json
import subprocess
import sys
import tempfile
import unittest

from test_locate_change import FIELD, chain_rpc, digest
from test_ticket import small
from ticket import LIMIT, SERVICES, capture, replay
from verify_ticket import CODES, verify


def never(*args):
    raise AssertionError("unexpected request")


class ConfirmBoundary(unittest.TestCase):
    def test_recheck_uses_only_two_pinned_blocks(self):
        base = chain_rpc(["0x01", "0x00", "0x00"])
        queried = {s: [] for s in SERVICES}

        def rpc(service, method, params):
            if method == "state_queryStorageAt":
                queried[service].append(params[1])
            return base(service, method, params)

        result = verify(small(), rpc)
        self.assertEqual(CODES[result["status"]], 0)
        for name, peer in result["peers"].items():
            self.assertEqual(queried[name], [digest(10), digest(11)])
            self.assertEqual(peer["parent_hash"], digest(10))
            self.assertEqual(peer["requests"], 10)
            self.assertEqual(peer["after"]["raw"], "0x00")

    def test_known_runtime_mismatch_at_the_same_hash_is_a_conflict(self):
        original = chain_rpc(["0x01", "0x00", "0x00"])
        for peers in [("archive",), SERVICES]:
            def fresh(name, method, args):
                reply = original(name, method, args)
                if name in peers and method == "state_getRuntimeVersion" and args == [digest(11)]:
                    reply["specVersion"] = 502
                return reply

            report = verify(small(), fresh)
            self.assertEqual(report["status"], "conflict")
            for name in peers:
                result = report["peers"][name]
                self.assertEqual((result["reason"], result["side"]), ("runtime_version", "after"))
                self.assertEqual(result["expected_runtime"], ["node-subtensor", 498])
                self.assertEqual(result["after"]["runtime"], ["node-subtensor", 502])

    def test_runtime_can_upgrade_between_parent_and_child(self):
        original = chain_rpc(["0x01", "0x00", "0x00"])

        def upgrade(name, method, args):
            reply = original(name, method, args)
            if method == "state_getRuntimeVersion" and args == [digest(11)]:
                reply["specVersion"] = 502
            return reply

        saved = capture(46, FIELD, 10, 12, upgrade)
        self.assertEqual(verify(saved, upgrade)["status"], "confirmed")
        self.assertEqual(verify(saved, original)["status"], "conflict")

    def test_search_probe_and_later_recording_must_agree_on_runtime(self):
        saved = small()
        first = next(row for row in saved["responses"]["archive"]
                     if row[0] == "state_getRuntimeVersion" and row[1] == [digest(10)])
        first[2]["specVersion"] = 502
        with self.assertRaisesRegex(ValueError, "runtime"):
            verify(saved, never)

    def test_consistent_recording_can_be_wrong(self):
        # The entire recording is internally consistent. Neither live service
        # agrees with the stored value reported for its child.
        recording = small()
        self.assertEqual(replay(recording)["status"], "located")
        report = verify(recording, chain_rpc(["0x01"] * 3))
        self.assertEqual(report["status"], "conflict")
        for peer in report["peers"].values():
            self.assertEqual((peer["side"], peer["reason"]), ("after", "stored_value"))
            self.assertEqual(peer["after"]["raw"], "0x01")
        self.assertEqual(report["after"]["raw"], "0x00")

    def test_malformed_and_equal_endpoints_do_not_call_a_node(self):
        ticket = small()
        ticket["responses"]["onfinality"].pop()
        with self.assertRaises(ValueError):
            verify(ticket, never)
        ticket = capture(46, FIELD, 10, 12, chain_rpc(["0x01", "0x00", "0x01"]))
        self.assertEqual(verify(ticket, never), {
            "status": "no_boundary", "peers": {}, "range": [10, 12], "field": FIELD, "netuid": 46})

    def test_missing_storage_is_distinct_from_explicit_zero(self):
        ticket = capture(46, "Tempo", 10, 11, chain_rpc([None, "0x0000"], "Tempo"))
        self.assertEqual(verify(ticket, chain_rpc([None, "0x0000"], "Tempo"))["status"], "confirmed")
        peer = verify(ticket, chain_rpc(["0x0000"] * 2, "Tempo"))["peers"]["archive"]
        self.assertEqual((peer["side"], peer["reason"]), ("before", "stored_value"))

    def test_a_peer_can_lag_or_fail_without_masking_a_conflict(self):
        def unavailable(service, method, params):
            if service == "archive":
                raise TimeoutError("do not leak this message")
            return live(service, method, params)

        for case, status in [("0x00", "incomplete"), ("0x01", "conflict")]:
            live = chain_rpc(["0x01", case, "0x00"])
            result = verify(small(), unavailable)
            self.assertNotIn("do not leak", json.dumps(result))
            self.assertEqual(result["status"], status)
            self.assertEqual(result["peers"]["archive"]["status"], "incomplete")
            self.assertEqual(CODES[status], 1 if status == "conflict" else 2)

    def test_peer_hash_header_runtime_and_network(self):
        base = chain_rpc(["0x01", "0x00", "0x00"])
        for case, reason in [
            ("network", "wrong_network"), ("behind", "behind"), ("fork", "block_hash"),
            ("broken", "parent_link"), ("height", "invalid_header"),
            ("runtime", "rpc_or_decode"), ("subnet", "subnet_absent"),
        ]:
            def rpc(service, method, params):
                x = base(service, method, params)
                if service == "archive":
                    return x
                if method == "chain_getBlockHash":
                    if case == "network" and params == [0]:
                        return digest(0)
                    if case == "fork" and params == [10]:
                        return digest(44)
                if case == "behind" and method == "chain_getFinalizedHead":
                    return digest(10)
                if method == "chain_getHeader" and params == [digest(11)]:
                    if case == "broken":
                        x["parentHash"] = digest(8)
                    if case == "height":
                        x["number"] = "0x10"
                if case == "runtime" and method == "state_getRuntimeVersion":
                    x["specVersion"] = 999
                if case == "subnet" and method == "state_queryStorageAt":
                    x[0]["changes"][0][1] = "0x00"
                return x

            with self.subTest(case=case):
                result = verify(small(), rpc)
                self.assertEqual(result["peers"]["archive"]["status"], "confirmed")
                self.assertEqual(result["peers"]["onfinality"]["reason"], reason)
                conflict = case in ("fork", "broken", "subnet")
                self.assertEqual(result["status"], "conflict" if conflict else "incomplete")

    def test_child_is_the_finalized_head(self):
        base = chain_rpc(["0x01", "0x00", "0x00"])

        def rpc(service, method, params):
            if method == "chain_getFinalizedHead":
                return digest(11)
            if method == "chain_getBlockHash" and params == [11]:
                self.fail("head already identifies this hash")
            return base(service, method, params)

        result = verify(small(), rpc)
        self.assertEqual(result["status"], "confirmed")
        self.assertEqual(result["peers"]["onfinality"]["requests"], 9)

    def test_cli_fails_as_json_before_network(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "ticket.json"
            for payload in [b'{"a":0,"a":1}', b"x" * (LIMIT + 1), b'{"format":null}']:
                path.write_bytes(payload)
                proc = subprocess.run([sys.executable, str(Path(__file__).with_name("verify_ticket.py")),
                                       str(path)], capture_output=True, timeout=10)
                self.assertEqual(proc.returncode, 2)
                self.assertEqual(json.loads(proc.stdout)["status"], "invalid")
                self.assertEqual(proc.stderr, b"")
