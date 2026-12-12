import unittest

from checkpoint import FINNEY, storage_keys
from locate_change import locate


FIELD = "CommitRevealWeightsEnabled"


def digest(height):
    return f"0x{height:064x}"


def chain_rpc(values, field=FIELD):
    keys = storage_keys(46)
    head = 10 + len(values)

    def rpc(endpoint, method, params):
        if method == "chain_getBlockHash":
            return FINNEY if params == [0] else digest(params[0])
        if method == "chain_getFinalizedHead":
            return digest(head)
        if method == "chain_getHeader":
            height = int(params[0], 16)
            return {"number": hex(height), "parentHash": digest(height - 1)}
        if method == "state_getRuntimeVersion":
            return {"specName": "node-subtensor", "specVersion": 498}
        if method == "state_queryStorageAt":
            wanted, block = params
            raw = {"NetworksAdded": "0x01", "Tempo": "0x6801",
                   "WeightsSetRateLimit": None, FIELD: "0x01"}
            raw[field] = values[int(block, 16) - 10]
            return [{"block": block, "changes": [[k, raw[keys[k]]] for k in wanted]}]
        raise AssertionError(method)

    return rpc


class ChangeSearch(unittest.TestCase):
    def test_returns_a_real_transition_when_setting_toggles_repeatedly(self):
        settings = ["0x01", "0x00", "0x01", "0x01", "0x00", "0x01", "0x00"]
        result = locate(46, FIELD, 10, 16, chain_rpc(settings))
        before, after = result["before"], result["after"]
        self.assertEqual(after["height"], before["height"] + 1)
        for observation in (before, after):
            self.assertEqual(observation["raw"], settings[observation["height"] - 10])
        self.assertNotEqual(before["value"], after["value"])
        self.assertEqual(set(result["child_parent_hashes"].values()), {before["hash"]})
        self.assertLessEqual(len(result["archive_probes"]), 5)

    def test_equal_ends_are_inconclusive_even_if_a_middle_block_differs(self):
        result = locate(46, FIELD, 10, 12, chain_rpc(["0x00", "0x01", "0x00"]))
        self.assertEqual(result["status"], "equal_endpoints")
        self.assertNotIn("after", result)

    def test_adjacent_absence_and_explicit_zero(self):
        result = locate(46, "Tempo", 10, 11, chain_rpc([None, "0x0000"], field="Tempo"))
        self.assertIsNone(result["before"]["value"])
        self.assertEqual(result["after"]["value"], 0)
        self.assertEqual(len(result["archive_probes"]), 2)

    def test_disagreement_bad_parent_and_missing_archive_state(self):
        base = chain_rpc(["0x01", "0x00", "0x00"])
        for failure, reason in [("storage", "different_storage"), ("parent", "parent"),
                                ("missing", "block 11")]:
            def rpc(endpoint, method, params):
                if method == "state_queryStorageAt" and params[1] == digest(11):
                    if endpoint == "archive" and failure == "missing":
                        raise ValueError("state discarded")
                    if endpoint == "onfinality" and failure == "storage":
                        return chain_rpc(["0x01"] * 3)(endpoint, method, params)
                record = base(endpoint, method, params)
                if (failure == "parent" and endpoint == "onfinality" and
                        method == "chain_getHeader" and params == [digest(11)]):
                    record["parentHash"] = digest(3)
                return record
            with self.subTest(failure=failure), self.assertRaisesRegex(ValueError, reason):
                locate(46, FIELD, 10, 12, rpc)

    def test_rejects_future_and_inverted_ranges(self):
        rpc = chain_rpc(["0x00", "0x01"])
        with self.assertRaisesRegex(ValueError, "finalized"):
            locate(46, FIELD, 10, 13, rpc)
        with self.assertRaisesRegex(ValueError, "increasing"):
            locate(46, FIELD, 11, 10, rpc)
