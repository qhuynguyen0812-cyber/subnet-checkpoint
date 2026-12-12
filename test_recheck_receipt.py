import json
from pathlib import Path
import unittest

from recheck_receipt import exit_code, recheck
from test_checkpoint import RecordedPeer


class IndependentRecheck(unittest.TestCase):
    def setUp(self):
        self.recording = RecordedPeer()
        self.receipt = self.recording.sample
        self.retry = json.loads(Path(__file__).with_name("pinned-recheck-9701103.json").read_bytes())

    def test_replay_pruned_and_archival_responses(self):
        def rpc(ep, method, args):
            if method == "state_queryStorageAt":
                self.assertEqual(args, self.retry["request"]["params"])
                observed = self.retry["responses"][ep]
                if "error" in observed:
                    raise ValueError(observed["error"]["message"])
                return observed["result"]
            return self.recording.rpc(ep, method, args)
        result = recheck(self.receipt, rpc)
        self.assertEqual(result["peers"]["onfinality"]["status"], "matches")
        self.assertIn("discarded", result["peers"]["finney"]["detail"])
        self.assertEqual(exit_code(result), 2)

    def test_complete_match(self):
        result = recheck(self.receipt, self.recording.rpc)
        self.assertEqual(exit_code(result), 0)

    def test_mismatch_and_unavailable(self):
        def rpc(ep, method, args):
            if ep == "finney":
                raise TimeoutError("test provider timed out")
            if method == "chain_getBlockHash" and args == [0]:
                return "0x" + "00" * 32
            return self.recording.rpc(ep, method, args)
        result = recheck(self.receipt, rpc)
        self.assertEqual(result["peers"]["onfinality"]["status"], "different_network")
        self.assertEqual(exit_code(result), 1)

    def test_other_supported_runtime_reported_at_same_hash(self):
        def rpc(ep, method, args):
            if ep == "onfinality" and method == "state_getRuntimeVersion":
                return {"specName": "node-subtensor", "specVersion": 498}
            return self.recording.rpc(ep, method, args)
        result = recheck(self.receipt, rpc)
        self.assertEqual(result["peers"]["onfinality"]["status"], "different_runtime")
        self.assertEqual(exit_code(result), 1)

    def test_mutated_chain_value(self):
        def rpc(ep, method, args):
            result = self.recording.rpc(ep, method, args)
            if ep == "onfinality" and method == "state_queryStorageAt":
                key, _ = result[0]["changes"][1]
                result[0]["changes"][1] = (key, "0x0000")
            return result
        result = recheck(self.receipt, rpc)
        self.assertEqual(result["peers"]["onfinality"]["changes"], {"Tempo": {"saved": 99, "live": 0}})
        self.assertEqual(exit_code(result), 1)
