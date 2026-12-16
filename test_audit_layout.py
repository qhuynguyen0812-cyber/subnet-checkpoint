"""Offline release checks for the archived runtime 507 layout."""
from copy import deepcopy
import json
from pathlib import Path
import unittest

from audit_layout import audit, describe_map
from checkpoint import FINNEY, read_state, storage_keys


class LayoutTest(unittest.TestCase):
    def test_batch_reader_matches_independent_metadata_audit(self):
        records = json.loads(Path(__file__).with_name("layout-507.json").read_bytes())
        self.assertEqual({r["netuid"] for r in records}, {1, 46})
        for record in records:
            keys = storage_keys(record["netuid"])
            fields = record["fields"]
            block = record["block"]

            def rpc(endpoint, method, params):
                if method == "state_getRuntimeVersion":
                    self.assertEqual(params, [block])
                    return {"specName": record["runtime"][0], "specVersion": record["runtime"][1]}
                self.assertEqual((method, params), ("state_queryStorageAt", [list(keys), block]))
                values = [[row["key"], row["raw"]] for row in fields.values()]
                return [{"block": block, "changes": values[::-1]}]

            state = read_state("archive", block, keys, rpc)
            self.assertEqual(state["runtime"], ["node-subtensor", 507])
            self.assertEqual(state["values"], {k: f["decoded"] for k, f in fields.items()})

    def test_v14_identity_wrapper_and_layout_drift(self):
        types = {1: {"path": ["common", "NetUid"], "def": {"composite": {"fields": [{"type": 2}]}}},
                 2: {"def": {"primitive": "u16"}}, 3: {"def": {"primitive": "u64"}}}
        spec = {"hashers": ["Identity"], "key": 1, "value": 3}
        describe_map(types, spec, "u64")
        for change in ({"hashers": ["Twox64Concat"]}, {"value": 2}, {"key": 3}):
            with self.assertRaises((KeyError, ValueError)):
                describe_map(types, {**spec, **change}, "u64")
        changed = deepcopy(types)
        changed[2]["def"]["primitive"] = "u32"
        with self.assertRaisesRegex(ValueError, "NetUid layout"):
            describe_map(changed, spec, "u64")

    def test_different_metadata_stops_before_decoding(self):
        def rpc(endpoint, method, params):
            head = "0x" + "f" * 64
            if method == "chain_getBlockHash":
                return FINNEY if params == [0] else head
            if method == "chain_getFinalizedHead":
                return head
            if method == "chain_getHeader":
                return {"number": "0x20"}
            if method == "state_getRuntimeVersion":
                return {"specName": "node-subtensor", "specVersion": 507}
            if method == "state_getMetadata":
                return "0x6d6574610e" + ("01" if endpoint == "archive" else "02")
            self.fail("Storage should not be read")

        with self.assertRaisesRegex(ValueError, "Archives disagree"):
            audit(32, 46, rpc)
