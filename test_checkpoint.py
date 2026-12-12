import json
from pathlib import Path
import unittest

from checkpoint import compare, decode, read_state, storage_keys


HERE = Path(__file__).resolve().parent


class RecordedPeer:
    """Serve the two observed Finney responses locally, with optional test perturbations."""

    def __init__(self):
        self.sample = json.loads((HERE / "finney-1.json").read_bytes())
        self.peers = {p["endpoint"]: p for p in self.sample["peers"]}
        self.calls = []

    def rpc(self, endpoint, method, args):
        self.calls.append((endpoint, method, args))
        peer = self.peers[endpoint]
        if method == "chain_getBlockHash":
            if args == [0]:
                return peer["genesis"]
            assert args == [self.sample["height"]]
            return self.sample["hashes"][0]
        if method == "chain_getFinalizedHead":
            return peer["finalized_hash"]
        if method == "chain_getHeader":
            assert args == [peer["finalized_hash"]]
            return {"number": hex(peer["finalized_height"])}
        state = peer["state"]
        assert args[-1] == self.sample["hashes"][0]
        if method == "state_getRuntimeVersion":
            return {"specName": state["runtime"][0], "specVersion": state["runtime"][1]}
        assert method == "state_queryStorageAt"
        return [{"block": args[-1], "changes": list(state["raw"].items())}]


class CheckpointTest(unittest.TestCase):
    def setUp(self):
        self.fixture = RecordedPeer()
        self.left = self.fixture.peers["finney"]
        self.right = self.fixture.peers["onfinality"]

    def run_probe(self, **kwargs):
        return compare("finney", "onfinality", 1, self.fixture.rpc, **kwargs)

    def test_live_capture_round_trip(self):
        self.assertEqual(self.run_probe(), self.fixture.sample)

    def test_later_peer_reads_the_earlier_finalized_block(self):
        self.right.update(finalized_height=self.right["finalized_height"] + 2, finalized_hash="0x" + "ab" * 32)
        result = self.run_probe()
        self.assertEqual(result["status"], "agreed")
        self.assertIn(("onfinality", "chain_getBlockHash", [self.left["finalized_height"]]), self.fixture.calls)

    def test_wrong_network_skips_storage(self):
        self.right["genesis"] = json.loads((HERE / "wrong-network.json").read_bytes())["peers"][1]["genesis"]
        self.assertEqual(self.run_probe()["status"], "wrong_network")
        self.assertFalse(any(m.startswith("state_") for _, m, _ in self.fixture.calls))

    def test_conflicting_blocks_skip_storage(self):
        self.right["finalized_hash"] = "0x" + "ab" * 32
        self.assertEqual(self.run_probe()["status"], "different_finalized_blocks")
        self.assertFalse(any(m.startswith("state_") for _, m, _ in self.fixture.calls))

    def test_different_tempo_is_visible(self):
        key = next(k for k, name in storage_keys(1).items() if name == "Tempo")
        self.right["state"]["raw"][key] = "0x6400"
        result = self.run_probe()
        self.assertEqual(result["status"], "different_storage")
        self.assertEqual([p["state"]["values"]["Tempo"] for p in result["peers"]], [99, 100])

    def test_missing_key_is_distinct_from_null(self):
        key = next(iter(self.right["state"]["raw"]))
        self.right["state"]["raw"].pop(key)
        with self.assertRaisesRegex(ValueError, "missing"):
            self.run_probe()
        self.assertIsNone(decode("Tempo", None))
        self.assertEqual(decode("Tempo", "0x0000"), 0)

    def test_unsupported_runtime_and_future_height(self):
        self.right["state"]["runtime"][1] += 1
        with self.assertRaisesRegex(ValueError, "unsupported runtime"):
            self.run_probe()
        with self.assertRaisesRegex(ValueError, "finalized"):
            self.run_probe(height=self.left["finalized_height"] + 1)

    def test_wrong_response_block_and_bad_bool(self):
        def rpc(ep, method, params):
            value = self.fixture.rpc(ep, method, params)
            if method == "state_queryStorageAt":
                value[0]["block"] = "0x" + "cd" * 32
            return value
        with self.assertRaisesRegex(ValueError, "different block"):
            read_state("finney", self.left["finalized_hash"], storage_keys(1), rpc)
        with self.assertRaisesRegex(ValueError, "bool"):
            decode("NetworksAdded", "0x02")


if __name__ == "__main__":
    unittest.main()
